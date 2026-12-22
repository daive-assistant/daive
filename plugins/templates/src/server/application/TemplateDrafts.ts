import { type DraftFile, type DraftSummary, Refused } from "@daive/sdk/contracts"
import { type Drafts, makeDrafts, PluginContext } from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Path, Stream } from "effect"
import { TemplatesMessages } from "../../messages.ts"
import { readTemplateFile } from "../../shared/issues.ts"
import type { SourceState } from "../../shared/rpcs.ts"
import { TEMPLATE_FILE } from "../../shared/template.ts"
import { templateRoute } from "../domain/routes.ts"
import { readTemplateFolder, type TemplateFolder, writeTemplateFile } from "./folder.ts"
import { AUTHOR_KIND, Templates } from "./Templates.ts"

const DRAFTS_FOLDER = "drafts"

/** Its title and line for the list, from `template.json` as it stands. */
export const draftWordsOf = (files: ReadonlyArray<DraftFile>) => {
  const { file } = readTemplateFile(
    files.find((one) => one.path === TEMPLATE_FILE)?.content ?? null,
  )
  const said = (text: string | undefined) =>
    text === undefined || text.trim() === "" ? null : text.trim()
  return { title: said(file?.label), detail: said(file?.description) }
}

/**
 * The drafts of new templates: a folder `<data>/drafts/<id>/` with a template's files, written by
 * the editor and by Claude, saved once as `<project>/templates/<name>/`, whole, where its author's
 * conversations follow it. A draft shows in its preview alone: no conversation can show it.
 */
export class TemplateDrafts extends Context.Service<
  TemplateDrafts,
  {
    readonly drafts: Drafts
    readonly changes: Stream.Stream<ReadonlyArray<DraftSummary>>
    readonly create: (input: {
      readonly id: string
      readonly files: ReadonlyArray<DraftFile>
      readonly from: string | null
      readonly origin: string | null
    }) => Effect.Effect<{ readonly id: string }, Refused>
    readonly read: (id: string) => Effect.Effect<TemplateFolder, Refused>
    readonly watch: (id: string) => Stream.Stream<SourceState, Refused>
    readonly write: (
      id: string,
      path: string,
      content: string | null,
      base: string | null,
    ) => Effect.Effect<string, Refused>
    /** Its first save, under `name`, as the editor showed it; compiled if it can be. */
    readonly save: (
      id: string,
      name: string,
      whole: string,
    ) => Effect.Effect<{ readonly name: string }, Refused>
    readonly discard: (id: string) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-templates/TemplateDrafts") {
  static readonly layer = Layer.effect(
    TemplateDrafts,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const context = yield* PluginContext
      const templates = yield* Templates
      const services = Context.make(FileSystem.FileSystem, fs).pipe(Context.add(Path.Path, path))
      const drafts = yield* makeDrafts({
        root: path.join(context.dataDirectory, DRAFTS_FOLDER),
        authorKind: AUTHOR_KIND,
        summaryOf: draftWordsOf,
      })
      const readIn = (dir: string) => readTemplateFolder(dir).pipe(Effect.provideContext(services))

      const read = Effect.fn("templates.TemplateDrafts.read")(function* (id: string) {
        return yield* readIn(yield* drafts.folderOf(id))
      })

      const create = Effect.fn("templates.TemplateDrafts.create")(function* (input: {
        readonly id: string
        readonly files: ReadonlyArray<DraftFile>
        readonly from: string | null
        readonly origin: string | null
      }) {
        // A copy takes what Daive reads of the template, links left out: never the folder whole.
        const copied = input.from === null ? [] : (yield* templates.read(input.from)).files
        const own = new Set(input.files.map((one) => one.path))
        const made = yield* drafts.create({
          id: input.id,
          files: [...copied.filter((one) => !own.has(one.path)), ...input.files],
          origin: input.origin,
        })
        return { id: made.id }
      })

      const watch = (id: string): Stream.Stream<SourceState, Refused> =>
        drafts.watch(id).pipe(
          Stream.mapEffect(
            (event): Effect.Effect<SourceState> =>
              event._tag === "Gone"
                ? Effect.succeed({ _tag: "Gone", savedAs: event.savedAs })
                : Effect.map(readIn(event.folder), (folder) => ({
                    _tag: "Source",
                    files: folder.files,
                    issues: folder.issues,
                    digest: folder.digest,
                    whole: folder.whole,
                    compiled: null,
                  })),
          ),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        )

      const save = Effect.fn("templates.TemplateDrafts.save")(function* (
        id: string,
        name: string,
        whole: string,
      ) {
        yield* drafts.promote(id, (draft) =>
          Effect.gen(function* () {
            const moveTo = yield* templates.free(name)
            const folder = yield* readIn(draft.folder)
            // Saved as it was shown: no file of Claude's I did not see.
            if (folder.whole !== whole) {
              return yield* new Refused({ message: TemplatesMessages.text("refused.draftChanged") })
            }
            if (folder.issues.length > 0) {
              return yield* new Refused({
                message: TemplatesMessages.text("refused.issues"),
                issues: folder.issues,
              })
            }
            yield* fs.makeDirectory(templates.folder, { recursive: true }).pipe(
              Effect.mapError(
                (error) =>
                  new Refused({
                    message: TemplatesMessages.text("refused.writeFailed", {
                      reason: error.message,
                    }),
                  }),
              ),
            )
            return {
              savedAs: name,
              moveTo,
              cwd: moveTo,
              label: name,
              href: templateRoute(name),
              title: folder.file?.label.trim() || name,
            }
          }),
        )
        yield* templates.refresh
        // Compiled as saved, when it can be: what it is shown with from now on. Its problems are
        // the editor's to show, and do not undo the save.
        yield* templates.compile(name).pipe(Effect.ignore)
        return { name }
      })

      return TemplateDrafts.of({
        drafts,
        changes: drafts.changes,
        create,
        read,
        watch,
        write: Effect.fn("templates.TemplateDrafts.write")(function* (id, at, content, base) {
          const folder = yield* drafts.folderOf(id)
          return yield* writeTemplateFile(folder, at, content, base).pipe(
            Effect.provideContext(services),
          )
        }),
        save,
        discard: Effect.fn("templates.TemplateDrafts.discard")(function* (id: string) {
          yield* drafts.discard(id)
        }),
      })
    }),
  )
}
