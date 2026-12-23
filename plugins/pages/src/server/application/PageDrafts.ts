import { ScriptFolders } from "@daive/plugin-scripts/server"
import { SCRIPT_FILE } from "@daive/plugin-scripts/shared"
import { TemplateFolders } from "@daive/plugin-templates/server"
import { TEMPLATE_FILE } from "@daive/plugin-templates/shared"
import {
  type DraftFile,
  type DraftSummary,
  draftLabelOf,
  issueOf,
  isUnderWay,
  Refused,
  type Text,
} from "@daive/sdk/contracts"
import {
  DRAFT_DAIVE_FOLDER,
  draftFileDigest,
  makeDrafts,
  PluginContext,
  Sessions,
  writeAtomically,
} from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Path, Schema, Semaphore, Stream } from "effect"
import { PagesMessages } from "../../messages.ts"
import { type PageParts, pageIssues } from "../../shared/link.ts"
import { BLANK_PAGE, type PageDocument, pageText, readPage, titleOf } from "../../shared/page.ts"
import { PagesPlugin } from "../../shared/plugin.ts"
import type { Draft, DraftScript, DraftState, DraftView } from "../../shared/rpcs.ts"
import { draftRoute, pageRoute } from "../domain/routes.ts"
import { Pages, type Project, partsOf } from "./Pages.ts"

const t = PagesMessages.text

/** The kind of the Author's sessions, in their origin. */
export const AUTHOR_KIND = "author"

/** What a draft holds: the page, its view (a template's folder) and its script (a script's). */
export const PAGE_FILE = "page.json"
export const VIEW_FOLDER = "view"
export const SCRIPT_FOLDER = "script"

/** Where a working copy came from: the digest each part had, which its save puts it back over. */
const Origin = Schema.Struct({ name: Schema.String, digest: Schema.String })
const Copied = Schema.Struct({
  version: Schema.Literal(1),
  page: Origin,
  view: Schema.NullOr(Origin),
  script: Schema.NullOr(Origin),
})
type Copied = typeof Copied.Type
const COPIED_FILE = `${DRAFT_DAIVE_FOLDER}/copied.json`
const decodeCopied = Schema.decodeUnknownOption(Schema.fromJsonString(Copied))

const refused = (message: Text) => new Refused({ message })

/** A draft as read, with what its save needs. */
interface DraftRead {
  readonly draft: Draft
  readonly folder: string
  readonly copied: Copied | null
}

const wordsOf = (files: ReadonlyArray<DraftFile>) => {
  const { document } = readPage(files.find((one) => one.path === PAGE_FILE)?.content ?? null)
  const said = (text: string | undefined) =>
    text === undefined || text.trim() === "" ? null : text.trim()
  return { title: said(document?.title), detail: said(document?.description) }
}

/**
 * The drafts of the pages: a folder each in the plugin's data, where Claude and I write a page
 * (`page.json`) with its view (`view/`) and its script (`script/`), nothing of which exists for
 * Daive until I save it. A page of mine is changed the same way, on a working copy: its view and
 * its script are copied, and go back to their places together. A save approves no script.
 */
export class PageDrafts extends Context.Service<
  PageDrafts,
  {
    readonly changes: Stream.Stream<ReadonlyArray<DraftSummary>>
    readonly folderOf: (id: string) => Effect.Effect<string, Refused>
    readonly create: (id: string) => Effect.Effect<void, Refused>
    /** The working copy of the page `name`, made when there is none; its conversation follows. */
    readonly edit: (name: string) => Effect.Effect<{ readonly id: string }, Refused>
    readonly read: (id: string) => Effect.Effect<Draft, Refused>
    readonly watch: (id: string) => Stream.Stream<DraftState, Refused>
    readonly write: (
      id: string,
      document: PageDocument,
      base: string,
    ) => Effect.Effect<void, Refused>
    readonly save: (id: string, name: string) => Effect.Effect<{ readonly name: string }, Refused>
    readonly discard: (id: string) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-pages/PageDrafts") {
  static readonly layer = Layer.effect(
    PageDrafts,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const context = yield* PluginContext
      const sessions = yield* Sessions
      const pages = yield* Pages
      const templates = yield* TemplateFolders
      const scripts = yield* ScriptFolders
      // One working copy of a page at a time, however often it is asked.
      const copying = yield* Semaphore.make(1)
      const drafts = yield* makeDrafts({
        root: path.join(context.dataDirectory, "drafts"),
        authorKind: AUTHOR_KIND,
        summaryOf: wordsOf,
      })
      const textOf = (file: string) =>
        fs.readFileString(file).pipe(Effect.orElseSucceed((): string | null => null))
      const writeFailed = (error: { readonly message: string }) =>
        refused(t("refused.write", { reason: error.message }))

      const viewOf = (
        folder: string,
        document: PageDocument | null,
        copied: Copied | null,
        project: Project,
      ) =>
        Effect.gen(function* () {
          const at = path.join(folder, VIEW_FOLDER)
          if ((yield* textOf(path.join(at, TEMPLATE_FILE))) !== null) {
            const read = yield* templates.read(at)
            const own: DraftView = {
              name: copied?.view?.name ?? null,
              own: true,
              changed: copied?.view == null || read.base !== copied.view.digest,
              files: read.files,
              file: read.file,
              issues: read.issues,
              digest: read.digest,
            }
            return own
          }
          const mine = project.views.find((one) => one.name === document?.view)
          if (mine === undefined) return null
          const read = yield* templates.files(mine.name).pipe(Effect.orElseSucceed(() => []))
          const view: DraftView = {
            name: mine.name,
            own: false,
            changed: false,
            files: read,
            file: mine.file,
            issues: mine.issues,
            digest: mine.digest,
          }
          return view
        })

      const scriptOf = (
        folder: string,
        document: PageDocument | null,
        copied: Copied | null,
        project: Project,
      ) =>
        Effect.gen(function* () {
          const at = path.join(folder, SCRIPT_FOLDER)
          if ((yield* textOf(path.join(at, SCRIPT_FILE))) !== null) {
            const { script, code } = yield* scripts.read(at)
            const name = copied?.script?.name ?? null
            const own: DraftScript = {
              name,
              own: true,
              changed: copied?.script == null || script.digest !== copied.script.digest,
              code,
              script: name === null ? script : { ...script, name },
            }
            return own
          }
          const mine = project.scripts.find((one) => one.name === document?.script)
          if (mine === undefined) return null
          const script: DraftScript = {
            name: mine.name,
            own: false,
            changed: false,
            code: "",
            script: mine,
          }
          return script
        })

      const readIn = (folder: string, project: Project) =>
        Effect.gen(function* () {
          const text = yield* textOf(path.join(folder, PAGE_FILE))
          const { document, reason } = readPage(text)
          const found = decodeCopied((yield* textOf(path.join(folder, COPIED_FILE))) ?? "")
          const copied = found._tag === "Some" ? found.value : null
          const view = yield* viewOf(folder, document, copied, project)
          const script = yield* scriptOf(folder, document, copied, project)
          const draft: Draft = {
            _tag: "Draft",
            page: copied?.page.name ?? null,
            document,
            digest: draftFileDigest(text ?? ""),
            view,
            script,
            issues:
              document === null
                ? [issueOf(t("issue.unreadable", { reason: reason ?? "" }), PAGE_FILE)]
                : pageIssues(document, partsIn(document, view, script, project)),
          }
          const read: DraftRead = { draft, folder, copied }
          return read
        })

      const load = Effect.fn("pages.PageDrafts.load")(function* (id: string) {
        return yield* readIn(yield* drafts.folderOf(id), yield* pages.project)
      })

      const watch = (id: string): Stream.Stream<DraftState, Refused> =>
        Stream.zipLatest(drafts.watch(id), pages.projectChanges).pipe(
          Stream.mapEffect(
            ([event, project]): Effect.Effect<DraftState> =>
              event._tag === "Gone"
                ? Effect.succeed({ _tag: "Gone", savedAs: event.savedAs })
                : Effect.map(readIn(event.folder, project), (read) => read.draft),
          ),
          Stream.takeUntil((state) => state._tag === "Gone"),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        )

      /** Moves the conversations about `from` to `to`: a page, and its working copy. */
      const follow = (
        from: string,
        to: { readonly cwd: string; readonly label: string; readonly href: string },
      ) =>
        Effect.gen(function* () {
          for (const one of yield* sessions.list) {
            if (
              one.origin?.plugin !== PagesPlugin.id ||
              one.origin.kind !== AUTHOR_KIND ||
              one.origin.label !== from ||
              isUnderWay(one.status)
            ) {
              continue
            }
            yield* sessions.own(one.id).pipe(
              Effect.flatMap((own) => own.relocate(to.cwd, { label: to.label, href: to.href })),
              Effect.catch((error) =>
                Effect.logWarning("A conversation did not follow its page", error),
              ),
            )
          }
        })

      const edit = Effect.fn("pages.PageDrafts.edit")(function* (name: string) {
        return yield* copying.withPermits(1)(
          Effect.gen(function* () {
            const { document, digest } = yield* pages.get(name)
            if (document === null) return yield* refused(t("refused.unreadable", { name }))
            for (const one of yield* drafts.list) {
              if (one.origin === originOf(name)) return { id: one.id }
            }
            const { id, folder } = yield* drafts.create({
              files: [{ path: PAGE_FILE, content: pageText(document) }],
              origin: originOf(name),
            })
            // A part that cannot be copied (gone, links in its folder) stays linked by its name.
            const copy = (
              part: string | undefined,
              at: string,
              into: (from: string, to: string) => Effect.Effect<string, Refused>,
            ) =>
              part === undefined
                ? Effect.succeed(null)
                : into(part, path.join(folder, at)).pipe(
                    Effect.map((held) => ({ name: part, digest: held })),
                    Effect.orElseSucceed(() => null),
                  )
            const copied: Copied = {
              version: 1,
              page: { name, digest },
              view: yield* copy(document.view, VIEW_FOLDER, templates.copy),
              script: yield* copy(document.script, SCRIPT_FOLDER, scripts.copy),
            }
            yield* writeAtomically(
              path.join(folder, COPIED_FILE),
              `${JSON.stringify(copied, null, 2)}\n`,
            ).pipe(
              Effect.provideService(FileSystem.FileSystem, fs),
              Effect.mapError(writeFailed),
              Effect.tapError(() => drafts.discard(id).pipe(Effect.ignore)),
            )
            yield* follow(name, { cwd: folder, label: draftLabelOf(id), href: draftRoute(id) })
            return { id }
          }),
        )
      })

      const save = Effect.fn("pages.PageDrafts.save")(function* (id: string, name: string) {
        yield* drafts.promote(id, ({ folder }) =>
          Effect.gen(function* () {
            const project = yield* pages.project
            const { draft, copied } = yield* readIn(folder, project)
            const { document, view, script } = draft
            if (document === null) {
              return yield* new Refused({ message: t("refused.issues"), issues: draft.issues })
            }
            const page = copied?.page ?? null
            const to = page?.name ?? name
            const viewAt = path.join(folder, VIEW_FOLDER)
            const scriptAt = path.join(folder, SCRIPT_FOLDER)
            const viewTo = view?.own === true ? (view.name ?? to) : document.view
            const scriptTo = script?.own === true ? (script.name ?? to) : document.script
            const { view: _view, script: _script, ...rest } = document
            const saved: PageDocument = {
              ...rest,
              ...(viewTo === undefined ? {} : { view: viewTo }),
              ...(scriptTo === undefined ? {} : { script: scriptTo }),
            }
            const puts = [
              ...(view?.own === true && view.changed && viewTo !== undefined
                ? [{ part: templates, to: viewTo, at: viewAt, base: copied?.view?.digest ?? null }]
                : []),
              ...(script?.own === true && script.changed && scriptTo !== undefined
                ? [
                    {
                      part: scripts,
                      to: scriptTo,
                      at: scriptAt,
                      base: copied?.script?.digest ?? null,
                    },
                  ]
                : []),
            ]
            yield* pages.save({
              previous: page?.name ?? null,
              name: to,
              document: saved,
              base: page?.digest ?? null,
              parts: partsIn(saved, view, script, project),
              // Each part is judged before any is written: refused, the three stay as they were.
              before: Effect.gen(function* () {
                for (const put of puts) {
                  const no = yield* put.part.refusal(put.to, put.at, put.base)
                  if (no !== null) return yield* no
                }
                for (const put of puts) yield* put.part.put(put.to, put.at, put.base)
              }),
            })
            return {
              savedAs: to,
              cwd: pages.folder,
              label: to,
              href: pageRoute(to),
              title: titleOf(to, saved),
            }
          }),
        )
        return { name: drafts.savedAs(id) ?? name }
      })

      return PageDrafts.of({
        changes: drafts.changes,
        folderOf: drafts.folderOf,
        create: Effect.fn("pages.PageDrafts.create")(function* (id: string) {
          yield* drafts.create({
            id,
            files: [{ path: PAGE_FILE, content: pageText(BLANK_PAGE) }],
          })
        }),
        edit,
        read: (id) => Effect.map(load(id), (read) => read.draft),
        watch,
        write: Effect.fn("pages.PageDrafts.write")(function* (id, document, base) {
          yield* drafts.write(id, PAGE_FILE, pageText(document), base)
        }),
        save,
        discard: Effect.fn("pages.PageDrafts.discard")(function* (id: string) {
          const { draft } = yield* load(id)
          yield* drafts.discard(id)
          if (draft.page !== null) {
            yield* follow(draftLabelOf(id), {
              cwd: pages.folder,
              label: draft.page,
              href: pageRoute(draft.page),
            })
          }
        }),
      })
    }),
  )
}

/** What the list says a working copy was made from. */
const originOf = (name: string): string => `page:${name}`

/** What the draft's page is judged with: its own view and script, else those it names. */
const partsIn = (
  document: PageDocument,
  view: DraftView | null,
  script: DraftScript | null,
  project: Project,
): PageParts => {
  const named = partsOf(document, project)
  return {
    ...named,
    view: view === null ? named.view : { file: view.file, issues: view.issues },
    script: script?.script ?? named.script,
  }
}
