import { MyScripts } from "@daive/plugin-scripts/server"
import { TemplateFolders } from "@daive/plugin-templates/server"
import type { Compilation, Values } from "@daive/plugin-templates/shared"
import {
  type CatalogSnapshot,
  issueOf,
  Refused,
  summaryOf,
  type TargetRef,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import {
  type AuthoredFileRefused,
  type AuthoredFolder,
  Catalog,
  makeAuthoredFiles,
} from "@daive/sdk/server"
import { Context, Effect, Layer, Semaphore, Stream, SubscriptionRef } from "effect"
import { PagesMessages } from "../../messages.ts"
import { type PageParts, pageIssues, sourceOfInput } from "../../shared/link.ts"
import { isPageName, PAGE_VERSION, PageDocument } from "../../shared/page.ts"
import type { PageEntry, PagesState, Prefill } from "../../shared/rpcs.ts"

const t = PagesMessages.text

const refused = (message: Text) => new Refused({ message })

/** What the project has to make a page of, as it is now. */
export type Project = Pick<PagesState, "views" | "scripts"> & Pick<PageParts, "kinds">

/** What the page `document` is judged with, among what the project has. */
export const partsOf = (document: PageDocument, project: Project): PageParts => ({
  view: project.views.find((one) => one.name === document.view) ?? null,
  script: project.scripts.find((one) => one.name === document.script) ?? null,
  scripts: project.scripts,
  kinds: project.kinds,
})

const entriesOf = (
  folder: AuthoredFolder<PageDocument>,
  project: Project,
): ReadonlyArray<PageEntry> =>
  [
    ...folder.files.map((one): PageEntry => {
      const parts = partsOf(one.value, project)
      const named = isPageName(one.id) ? [] : [issueOf(t("issue.name", { name: one.id }), "name")]
      return {
        name: one.id,
        file: one.file,
        document: one.value,
        digest: one.digest,
        view: project.views.find((view) => view.name === one.value.view) ?? null,
        script: parts.script,
        issues: [...named, ...pageIssues(one.value, parts)],
      }
    }),
    ...folder.unreadable.map(
      (one): PageEntry => ({
        name: one.id,
        file: one.file,
        document: null,
        digest: "",
        view: null,
        script: null,
        issues: [issueOf(t("issue.unreadable", { reason: one.reason }))],
      }),
    ),
  ].toSorted((a, b) => a.name.localeCompare(b.name))

/**
 * My pages, one JSON file each in the plugin's authored folder (`<project>/pages/<name>.json`, in
 * git with the project): the file is the truth, read again when it changes, never written over when
 * it does not read. What each names (a template, a script, a kind of target) is read with it, and
 * what no longer fits is an issue. This service starts nothing and approves nothing.
 */
export class Pages extends Context.Service<
  Pages,
  {
    /** Where the files are. */
    readonly folder: string
    readonly changes: Stream.Stream<PagesState>
    readonly now: Effect.Effect<PagesState>
    readonly project: Effect.Effect<Project>
    readonly projectChanges: Stream.Stream<Project>
    readonly get: (name: string) => Effect.Effect<PageEntry, Refused>
    /** The code of its view as it is now, compiled. */
    readonly view: (name: string) => Effect.Effect<Compilation, Refused>
    /** What `target` gives its view: each field it takes, read through the target's kind. */
    readonly prefill: (name: string, target: TargetRef) => Effect.Effect<Prefill, Refused>
    readonly save: (input: {
      readonly previous: string | null
      readonly name: string
      readonly document: PageDocument
      readonly base: string | null
      /** What is about to be there for it: a draft's own view and script, put with it. */
      readonly parts?: PageParts
      /** Done once the page may be written, before it is: refused, nothing is written. */
      readonly before?: Effect.Effect<void, Refused>
    }) => Effect.Effect<void, Refused>
    readonly remove: (name: string, base: string) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-pages/Pages") {
  static readonly layer = Layer.effect(
    Pages,
    Effect.gen(function* () {
      const catalog = yield* Catalog
      const scripts = yield* MyScripts
      const templates = yield* TemplateFolders
      const authored = yield* makeAuthoredFiles({ schema: PageDocument, version: PAGE_VERSION })
      // The digest is compared and the file written under one lock: two saves never both pass.
      const lock = yield* Semaphore.make(1)

      const state = yield* SubscriptionRef.make<{
        readonly project: Project
        readonly pages: PagesState
      } | null>(null)
      const kinds = catalog.changes.pipe(
        Stream.map((snapshot: CatalogSnapshot) =>
          snapshot.targetKinds.map(({ kind, fields }) => ({ kind, fields })),
        ),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      )
      const stateOf = (project: Project, folder: AuthoredFolder<PageDocument>): PagesState => ({
        pages: entriesOf(folder, project),
        views: project.views,
        scripts: project.scripts,
      })
      yield* Stream.zipLatest(
        authored.changes,
        Stream.zipLatestWith(
          Stream.zipLatest(templates.changes, scripts.changes),
          kinds,
          ([views, mine], known): Project => ({ views, scripts: mine, kinds: known }),
        ),
      ).pipe(
        Stream.runForEach(([folder, project]) =>
          SubscriptionRef.set(state, { project, pages: stateOf(project, folder) }),
        ),
        Effect.forkScoped,
      )
      const known = SubscriptionRef.changes(state).pipe(
        Stream.filter((one): one is NonNullable<typeof one> => one !== null),
      )
      const projectChanges = known.pipe(
        Stream.map((one) => one.project),
        Stream.changesWith((a, b) => a === b),
      )
      const project = Effect.flatMap(Stream.runHead(projectChanges), (found) =>
        found._tag === "Some"
          ? Effect.succeed(found.value)
          : Effect.die("The project of the pages is not followed any more"),
      )
      /** The pages as the disk says them now. */
      const now = Effect.gen(function* () {
        return stateOf(yield* project, yield* authored.current)
      })

      const find = (all: PagesState, name: string) => {
        const found = all.pages.find((one) => one.name === name)
        return found === undefined
          ? Effect.fail(refused(t("refused.unknown", { name })))
          : Effect.succeed(found)
      }
      const get = Effect.fn("pages.Pages.get")(function* (name: string) {
        return yield* find(yield* now, name)
      })

      const written = <A>(effect: Effect.Effect<A, AuthoredFileRefused>) =>
        effect.pipe(
          Effect.mapError(({ detail }) => refused(t("refused.write", { reason: detail }))),
        )

      const prefill = Effect.fn("pages.Pages.prefill")(function* (name: string, target: TargetRef) {
        const { document, view } = yield* get(name)
        if (document === null || view?.file == null || document.target !== target.kind) {
          return yield* refused(t("refused.target"))
        }
        const snapshot = yield* catalog
          .resolve(target)
          .pipe(Effect.mapError(() => refused(t("refused.targetGone"))))
        const fields = (yield* project).kinds.find((one) => one.kind === target.kind)?.fields ?? []
        const values: Record<string, Value> = {}
        for (const input of view.file.inputs) {
          const source = sourceOfInput(document, input, fields)
          if (source === null || !("field" in source)) continue
          const { field } = source
          const value = yield* catalog
            .readField(target, field)
            .pipe(Effect.mapError(() => refused(t("refused.field", { field }))))
          if (value !== null) values[input.name] = value
        }
        const given: Values = values
        return { target: summaryOf(snapshot), values: given }
      })

      const save = Effect.fn("pages.Pages.save")(function* ({
        previous,
        name,
        document,
        base,
        parts,
        before,
      }: {
        readonly previous: string | null
        readonly name: string
        readonly document: PageDocument
        readonly base: string | null
        readonly parts?: PageParts
        readonly before?: Effect.Effect<void, Refused>
      }) {
        yield* lock.withPermits(1)(
          Effect.gen(function* () {
            if (!isPageName(name)) {
              return yield* new Refused({
                message: t("refused.name"),
                issues: [issueOf(t("refused.name"), "name")],
              })
            }
            const all = yield* now
            const issues = pageIssues(document, parts ?? partsOf(document, yield* project))
            if (issues.length > 0) {
              return yield* new Refused({ message: t("refused.issues"), issues })
            }
            if (previous !== null && (yield* find(all, previous)).digest !== base) {
              return yield* refused(t("refused.changed"))
            }
            if (name !== previous && all.pages.some((one) => one.name === name)) {
              const message = t("refused.taken", { name })
              return yield* new Refused({ message, issues: [issueOf(message, "name")] })
            }
            if (before !== undefined) yield* before
            yield* written(authored.write(name, document))
            if (previous !== null && previous !== name) yield* written(authored.remove(previous))
          }),
        )
      })

      return Pages.of({
        folder: authored.folder,
        changes: known.pipe(
          Stream.map((one) => one.pages),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        ),
        now,
        project,
        projectChanges,
        get,
        view: Effect.fn("pages.Pages.view")(function* (name: string) {
          const { document, view } = yield* get(name)
          if (document === null || view === null) return yield* refused(t("refused.view"))
          return yield* templates.code(view.name)
        }),
        prefill,
        save,
        remove: Effect.fn("pages.Pages.remove")(function* (name: string, base: string) {
          yield* lock.withPermits(1)(
            Effect.gen(function* () {
              const found = yield* find(yield* now, name)
              if (found.digest !== base) return yield* refused(t("refused.changed"))
              yield* written(authored.remove(name))
            }),
          )
        }),
      })
    }),
  )
}
