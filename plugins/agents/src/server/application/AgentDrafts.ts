import type { DraftFile, DraftSummary, NamedSchema, Refused } from "@daive/sdk/contracts"
import { type Drafts, makeDrafts, PluginContext } from "@daive/sdk/server"
import { Context, Effect, Layer, Path, Stream } from "effect"
import { type AgentDocument, textOf } from "../../shared/document.ts"
import type { AgentDraftState, AgentEntry } from "../../shared/rpcs.ts"
import { agentRoute } from "../domain/agent.ts"
import { AgentStore, entryOf } from "./AgentStore.ts"

/** The file of an agent in its draft's folder. */
export const DRAFT_FILE = "agent.json"

/** The folder of the drafts, under the plugin's data folder (`.daive/`, never in git). */
export const DRAFTS_FOLDER = "drafts"

/** The kind of the Author's sessions, in their origin: those about a draft follow it. */
export const AUTHOR_KIND = "author"

/** A draft's `agent.json` as an entry: its name is the document's, so none is "the wrong file". */
export const draftEntryOf = (
  text: string,
  file: string,
  updatedAt: number,
  schemas: ReadonlyArray<NamedSchema> = [],
): AgentEntry => {
  let name = ""
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed !== null && typeof parsed === "object" && "name" in parsed) {
      name = typeof parsed.name === "string" ? parsed.name : ""
    }
  } catch {
    name = ""
  }
  return entryOf(name, text, file, updatedAt, schemas)
}

/** Its title and line for the list, from `agent.json` as it stands (half written, maybe). */
export const draftWordsOf = (
  files: ReadonlyArray<DraftFile>,
): { readonly title: string | null; readonly detail: string | null } => {
  const text = files.find((one) => one.path === DRAFT_FILE)?.content
  if (text === undefined) return { title: null, detail: null }
  try {
    const parsed = JSON.parse(text) as { label?: unknown; description?: unknown }
    const label = typeof parsed.label === "string" ? parsed.label.trim() : ""
    const description = typeof parsed.description === "string" ? parsed.description.trim() : ""
    return { title: label === "" ? null : label, detail: description === "" ? null : description }
  } catch {
    return { title: null, detail: null }
  }
}

/**
 * The drafts of new agents: a folder `<data>/drafts/<id>/` holding `agent.json`, made by my
 * first change of a new agent (or my first message to Claude about it), written by the editor and by Claude, saved once into the project's agents (the
 * store, `<project>/agents/<name>.json`) where its author follows it.
 */
export class AgentDrafts extends Context.Service<
  AgentDrafts,
  {
    readonly drafts: Drafts
    readonly changes: Stream.Stream<ReadonlyArray<DraftSummary>>
    /** Makes the draft `id`, or gives the one already there as it is. */
    readonly create: (input: {
      readonly id: string
      readonly document: AgentDocument
      readonly origin: string | null
    }) => Effect.Effect<{ readonly id: string; readonly entry: AgentEntry }, Refused>
    readonly watch: (id: string) => Stream.Stream<AgentDraftState, Refused>
    readonly write: (
      id: string,
      document: AgentDocument,
      base: string | null,
    ) => Effect.Effect<AgentEntry, Refused>
    readonly discard: (id: string) => Effect.Effect<void, Refused>
    readonly promote: (id: string, document: AgentDocument) => Effect.Effect<AgentEntry, Refused>
    /** The draft's `agent.json`, read now, as an entry; `Refused` when there is no such draft. */
    readonly entry: (id: string) => Effect.Effect<AgentEntry, Refused>
  }
>()("@daive/plugin-agents/AgentDrafts") {
  static readonly layer = Layer.effect(
    AgentDrafts,
    Effect.gen(function* () {
      const context = yield* PluginContext
      const path = yield* Path.Path
      const store = yield* AgentStore
      const drafts = yield* makeDrafts({
        root: path.join(context.dataDirectory, DRAFTS_FOLDER),
        authorKind: AUTHOR_KIND,
        summaryOf: draftWordsOf,
        follows: (file) => file === DRAFT_FILE,
      })

      const entryIn = (folder: string, files: ReadonlyArray<DraftFile>, changedAt: number) =>
        Effect.map(store.schemas.now, (schemas) =>
          draftEntryOf(
            files.find((one) => one.path === DRAFT_FILE)?.content ?? "",
            path.join(folder, DRAFT_FILE),
            changedAt,
            schemas,
          ),
        )

      const create = Effect.fn("agents.AgentDrafts.create")(function* (input: {
        readonly id: string
        readonly document: AgentDocument
        readonly origin: string | null
      }) {
        const made = yield* drafts.create({
          id: input.id,
          files: [{ path: DRAFT_FILE, content: textOf(input.document) }],
          origin: input.origin,
        })
        return { id: made.id, entry: yield* entryIn(made.folder, made.files, made.changedAt) }
      })

      const discard = Effect.fn("agents.AgentDrafts.discard")(function* (id: string) {
        yield* drafts.discard(id)
      })

      const watch = (id: string): Stream.Stream<AgentDraftState, Refused> =>
        Stream.zipLatest(drafts.watch(id), store.schemas.changes).pipe(
          Stream.mapEffect(
            ([event]): Effect.Effect<AgentDraftState> =>
              event._tag === "Gone"
                ? Effect.succeed({ _tag: "Gone", savedAs: event.savedAs })
                : Effect.map(
                    entryIn(event.folder, event.files, event.changedAt),
                    (entry): AgentDraftState => ({ _tag: "Draft", id, entry }),
                  ),
          ),
          Stream.takeUntil((state) => state._tag === "Gone"),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        )

      const entry = Effect.fn("agents.AgentDrafts.entry")(function* (id: string) {
        const read = yield* drafts.read(id)
        return yield* entryIn(read.folder, read.files, read.changedAt)
      })

      const write = Effect.fn("agents.AgentDrafts.write")(function* (
        id: string,
        document: AgentDocument,
        base: string | null,
      ) {
        yield* drafts.write(id, DRAFT_FILE, textOf(document), base)
        return yield* entry(id)
      })

      const promote = Effect.fn("agents.AgentDrafts.promote")(function* (
        id: string,
        document: AgentDocument,
      ) {
        const { entry } = yield* drafts.promote(id, () =>
          Effect.map(store.save(document, null, null), (entry) => ({
            entry,
            savedAs: entry.name,
            cwd: store.folder,
            label: entry.name,
            href: agentRoute(entry.name),
            title: document.label.trim() || entry.name,
          })),
        )
        return entry
      })

      return AgentDrafts.of({
        drafts,
        changes: drafts.changes,
        create,
        watch,
        write,
        discard,
        promote,
        entry,
      })
    }),
  )
}
