import {
  type DraftFile,
  DraftMessages,
  type DraftSummary,
  fingerprint,
  Refused,
} from "@daive/sdk/contracts"
import {
  Catalog,
  DRAFT_DAIVE_FOLDER,
  type Drafts,
  draftFileDigest,
  makeDrafts,
  PluginContext,
} from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Path, Stream } from "effect"
import { ScriptMessages } from "../../messages.ts"
import type { ScriptDraftState } from "../../shared/rpcs.ts"
import {
  SCRIPT_FILE,
  SCRIPT_PROGRAM,
  type ScriptFile,
  type ScriptInfo,
} from "../../shared/script.ts"
import { scriptEditorRoute } from "../domain/routes.ts"
import { readScriptJson, scriptJsonOf } from "../domain/scriptFolder.ts"
import { functionsNow, withWritesIssues } from "./declaredWrites.ts"
import { folderFilesOf } from "./folderFiles.ts"
import { readScriptFolder, Scripts } from "./Scripts.ts"

/** The folder of the drafts, under the plugin's data folder (never in git). */
export const DRAFTS_FOLDER = "drafts"

/** The kind of the Author's sessions, in their origin: those about a draft follow it. */
export const AUTHOR_KIND = "author"

/**
 * The name a draft is read under before it has one: a name of the pattern, so that its issues
 * hold none about the name it does not have yet.
 */
const UNNAMED = "draft"

/** What a write of the editor names as its `base`: the two files it writes, as they read. */
export const draftBaseOf = (file: string | null, code: string | null): string =>
  fingerprint([
    [SCRIPT_FILE, file],
    [SCRIPT_PROGRAM, code],
  ])

/** Its title and line for the list, from `script.json` as it stands (half written, maybe). */
export const draftWordsOf = (
  files: ReadonlyArray<DraftFile>,
): { readonly title: string | null; readonly detail: string | null } => {
  const text = files.find((one) => one.path === SCRIPT_FILE)?.content
  if (text === undefined) return { title: null, detail: null }
  try {
    const parsed = JSON.parse(text) as { title?: unknown; description?: unknown }
    const title = typeof parsed.title === "string" ? parsed.title.trim() : ""
    const description = typeof parsed.description === "string" ? parsed.description.trim() : ""
    return { title: title === "" ? null : title, detail: description === "" ? null : description }
  } catch {
    return { title: null, detail: null }
  }
}

/** What the first save of a draft is given: the editor's name, file and code. */
export interface SaveDraftInput {
  readonly id: string
  readonly name: string
  readonly file: ScriptFile
  readonly code: string
  /** The draft's `digest` the editor last read: its folder as it was shown to me. */
  readonly digest: string
}

/**
 * The drafts of new scripts: a folder `<data>/drafts/<id>/` holding `script.json`, `script.ts` and
 * whatever Claude writes beside them, made by my first change of a new script (or my first message to
 * Claude about it), written by the editor and by Claude, saved once as `<project>/scripts/<name>/`, whole, where its author's
 * conversations follow it. A draft is never an action: nothing launches it but a test
 * (`ScriptTests`), which runs a copy.
 */
export class ScriptDrafts extends Context.Service<
  ScriptDrafts,
  {
    readonly drafts: Drafts
    readonly changes: Stream.Stream<ReadonlyArray<DraftSummary>>
    /** Makes the draft `id`, or gives the one already there as it is. */
    readonly create: (input: {
      readonly id: string
      readonly file: ScriptFile
      readonly code: string
      readonly from: string | null
      readonly origin: string | null
    }) => Effect.Effect<Extract<ScriptDraftState, { _tag: "Draft" }>, Refused>
    readonly watch: (id: string) => Stream.Stream<ScriptDraftState, Refused>
    /** The draft `id` as it is now; `Refused` when there is none. */
    readonly read: (
      id: string,
    ) => Effect.Effect<Extract<ScriptDraftState, { _tag: "Draft" }>, Refused>
    readonly write: (input: {
      readonly id: string
      readonly file: ScriptFile
      readonly code: string
      readonly base: string | null
    }) => Effect.Effect<ScriptDraftState, Refused>
    readonly discard: (id: string) => Effect.Effect<void, Refused>
    /** Its first save: the script it became, as `Scripts.save` gives it. */
    readonly save: (input: SaveDraftInput) => Effect.Effect<ScriptInfo, Refused>
  }
>()("@daive/plugin-scripts/ScriptDrafts") {
  static readonly layer = Layer.effect(
    ScriptDrafts,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const context = yield* PluginContext
      const scripts = yield* Scripts
      const catalog = yield* Catalog
      const { readText } = folderFilesOf(fs)
      const drafts = yield* makeDrafts({
        root: path.join(context.dataDirectory, DRAFTS_FOLDER),
        authorKind: AUTHOR_KIND,
        summaryOf: draftWordsOf,
      })

      /** The draft `id` in `folder`, read as a script's folder is, its writes checked. */
      const stateIn = (id: string, folder: string) =>
        Effect.gen(function* () {
          const read = yield* readScriptFolder(
            fs,
            path,
            UNNAMED,
            folder,
            yield* scripts.schemas.now,
            [DRAFT_DAIVE_FOLDER],
          )
          const checked = withWritesIssues(read.script, yield* functionsNow(catalog))
          const state: Extract<ScriptDraftState, { _tag: "Draft" }> = {
            _tag: "Draft",
            id,
            file: read.source.file,
            code: read.source.code,
            base: draftBaseOf(read.texts.file, read.texts.code),
            digest: read.script.digest,
            issues: checked.issues,
            others: read.fingerprints
              .map((one) => one.path)
              .filter((one) => one !== SCRIPT_FILE && one !== SCRIPT_PROGRAM),
          }
          return state
        })

      const read = Effect.fn("scripts.ScriptDrafts.read")(function* (id: string) {
        return yield* stateIn(id, yield* drafts.folderOf(id))
      })

      const create = Effect.fn("scripts.ScriptDrafts.create")(function* (input: {
        readonly id: string
        readonly file: ScriptFile
        readonly code: string
        readonly from: string | null
        readonly origin: string | null
      }) {
        const copyFrom = input.from === null ? undefined : yield* scripts.folderOf(input.from)
        const raw =
          copyFrom === undefined
            ? {}
            : yield* Effect.map(readText(path.join(copyFrom, SCRIPT_FILE)), (text) => {
                const read = text === null ? null : readScriptJson(text)
                return read?._tag === "Read" ? read.raw : {}
              })
        const made = yield* drafts.create({
          id: input.id,
          files: [
            { path: SCRIPT_FILE, content: scriptJsonOf(input.file, raw) },
            { path: SCRIPT_PROGRAM, content: input.code },
          ],
          copyFrom,
          origin: input.origin,
        })
        return yield* stateIn(made.id, made.folder)
      })

      const watch = (id: string): Stream.Stream<ScriptDraftState, Refused> =>
        Stream.zipLatest(drafts.watch(id), scripts.schemas.changes).pipe(
          Stream.mapEffect(
            ([event]): Effect.Effect<ScriptDraftState> =>
              event._tag === "Gone"
                ? Effect.succeed({ _tag: "Gone", savedAs: event.savedAs })
                : stateIn(id, event.folder),
          ),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        )

      const write = Effect.fn("scripts.ScriptDrafts.write")(function* (input: {
        readonly id: string
        readonly file: ScriptFile
        readonly code: string
        readonly base: string | null
      }) {
        const folder = yield* drafts.folderOf(input.id)
        const fileText = yield* readText(path.join(folder, SCRIPT_FILE))
        const codeText = yield* readText(path.join(folder, SCRIPT_PROGRAM))
        if (input.base !== null && input.base !== draftBaseOf(fileText, codeText)) {
          return yield* new Refused({ message: DraftMessages.text("changed") })
        }
        const raw = fileText === null ? null : readScriptJson(fileText)
        // Each file written only as it was read: a write of Claude's in between is refused.
        const baseOf = (text: string | null) =>
          input.base === null || text === null ? null : draftFileDigest(text)
        yield* drafts.write(
          input.id,
          SCRIPT_FILE,
          scriptJsonOf(input.file, raw?._tag === "Read" ? raw.raw : {}),
          baseOf(fileText),
        )
        yield* drafts.write(input.id, SCRIPT_PROGRAM, input.code, baseOf(codeText))
        return yield* stateIn(input.id, folder)
      })

      const save = Effect.fn("scripts.ScriptDrafts.save")(function* (input: SaveDraftInput) {
        const { saved } = yield* drafts.promote(input.id, (draft) =>
          Effect.gen(function* () {
            // The save approves the whole folder: only as the editor showed it, no file of
            // Claude's that I was not shown. Its turn is over (`promote`), so it stays so.
            const read = yield* readScriptFolder(
              fs,
              path,
              UNNAMED,
              draft.folder,
              yield* scripts.schemas.now,
              [DRAFT_DAIVE_FOLDER],
            )
            if (read.script.digest !== input.digest) {
              return yield* new Refused({ message: ScriptMessages.text("refused.draftChanged") })
            }
            const saved = yield* scripts.save({
              previous: null,
              name: input.name,
              file: input.file,
              code: input.code,
              base: null,
              force: false,
              from: { folder: draft.folder, aside: [DRAFT_DAIVE_FOLDER] },
            })
            return {
              saved,
              savedAs: saved.name,
              cwd: path.join(scripts.folder, saved.name),
              label: saved.name,
              href: scriptEditorRoute(saved.name),
              title: input.file.title?.trim() || saved.name,
            }
          }),
        )
        return saved
      })

      return ScriptDrafts.of({
        drafts,
        changes: drafts.changes,
        create,
        watch,
        read,
        write,
        discard: Effect.fn("scripts.ScriptDrafts.discard")(function* (id: string) {
          yield* drafts.discard(id)
        }),
        save,
      })
    }),
  )
}
