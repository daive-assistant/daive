import { join } from "node:path"
import type { DraftFile, Refused } from "@daive/sdk/contracts"
import { makeDrafts, PluginContext, Sessions } from "@daive/sdk/server"
import { Effect, type FileSystem, type Path, type Scope, Semaphore, Stream } from "effect"
import type { Ontology, OntologyDraft, OntologyState } from "../../../shared/index.ts"
import { ontologyText, readOntology } from "./document.ts"

/** The file of the draft in its folder. */
export const DRAFT_FILE = "ontology.json"
/** The author's sessions, in their origin. */
export const AUTHOR_KIND = "ontology"

/**
 * The draft of the ontology Claude and I write, in the plugin's data: one at a time, since there is
 * one ontology. It changes nothing until I save it, from the editor.
 */
export interface OntologyDrafts {
  /** The draft under way, at once and then on every change. */
  readonly changes: Stream.Stream<string | null>
  /**
   * The draft `id`, made from `document`; the one under way when there is one. `from`: the digest
   * of the ontology it starts from, `null` when there is none.
   */
  readonly create: (
    id: string,
    document: Ontology,
    from: string | null,
  ) => Effect.Effect<{ readonly id: string; readonly state: OntologyState }, Refused>
  readonly read: (id: string) => Effect.Effect<OntologyState, Refused>
  readonly folderOf: (id: string) => Effect.Effect<string, Refused>
  readonly watch: (id: string) => Stream.Stream<OntologyDraft, Refused>
  readonly write: (
    id: string,
    document: Ontology,
    base: string | null,
  ) => Effect.Effect<OntologyState, Refused>
  readonly discard: (id: string) => Effect.Effect<void, Refused>
  /** The draft was saved as the project's ontology: it goes, and its conversation with it. */
  readonly afterSave: (id: string | null) => Effect.Effect<void>
}

export const makeOntologyDrafts: Effect.Effect<
  OntologyDrafts,
  never,
  FileSystem.FileSystem | Path.Path | PluginContext | Scope.Scope | Sessions
> = Effect.gen(function* () {
  const { dataDirectory } = yield* PluginContext
  const sessions = yield* Sessions
  const drafts = yield* makeDrafts({
    root: join(dataDirectory, "drafts"),
    authorKind: AUTHOR_KIND,
    follows: (path) => path === DRAFT_FILE,
  })
  const making = yield* Semaphore.make(1)

  const stateIn = (folder: string, files: ReadonlyArray<DraftFile>): OntologyState =>
    readOntology(
      files.find(({ path }) => path === DRAFT_FILE)?.content ?? "",
      join(folder, DRAFT_FILE),
    )
  const read = (id: string) =>
    Effect.map(drafts.read(id), ({ folder, files }) => stateIn(folder, files))

  /** The conversations about `id` end: there is nothing left for them to write. */
  const closeAuthors = (id: string) =>
    Effect.gen(function* () {
      for (const author of yield* drafts.authors(id)) {
        yield* sessions.own(author.id).pipe(
          Effect.flatMap((own) => own.close("keep")),
          Effect.catch(({ message }) =>
            Effect.logWarning("An author of the ontology was not closed", message),
          ),
        )
      }
    })

  return {
    changes: drafts.changes.pipe(
      Stream.map((all) => all[0]?.id ?? null),
      Stream.changes,
    ),
    create: Effect.fn("knowledge.OntologyDrafts.create")(function* (id, document, from) {
      return yield* making.withPermit(
        Effect.gen(function* () {
          const [held] = yield* drafts.list
          const made =
            held === undefined
              ? yield* drafts.create({
                  id,
                  files: [{ path: DRAFT_FILE, content: ontologyText(document) }],
                  origin: from,
                })
              : yield* drafts.read(held.id)
          return { id: made.id, state: stateIn(made.folder, made.files) }
        }),
      )
    }),
    read,
    folderOf: drafts.folderOf,
    watch: (id) =>
      Stream.unwrap(
        Effect.map(drafts.list, (all) => {
          const from = all.find((one) => one.id === id)?.origin ?? null
          return Stream.map(
            drafts.watch(id),
            (event): OntologyDraft =>
              event._tag === "Gone"
                ? { _tag: "Gone", saved: event.savedAs !== null }
                : { _tag: "Draft", id, state: stateIn(event.folder, event.files), from },
          )
        }),
      ),
    write: Effect.fn("knowledge.OntologyDrafts.write")(function* (id, document, base) {
      yield* drafts.write(id, DRAFT_FILE, ontologyText(document), base)
      return yield* read(id)
    }),
    discard: Effect.fn("knowledge.OntologyDrafts.discard")(function* (id) {
      yield* closeAuthors(id)
      yield* drafts.discard(id)
    }),
    afterSave: Effect.fn("knowledge.OntologyDrafts.afterSave")(function* (id) {
      if (id === null) return
      yield* closeAuthors(id)
      yield* drafts
        .promote(id, ({ folder }) =>
          Effect.succeed({ savedAs: DRAFT_FILE, cwd: folder, label: AUTHOR_KIND }),
        )
        .pipe(
          // The ontology is saved already: a draft that stays is thrown away by hand.
          Effect.catch(({ message }) =>
            Effect.logWarning("The draft of the ontology was not cleared", message),
          ),
        )
    }),
  }
})
