import { type Issue, Refused, type TargetRef } from "@daive/sdk/contracts"
import { PluginSettings } from "@daive/sdk/server"
import { Effect, Option, Stream } from "effect"
import type { RpcGroup } from "effect/rpc"
import { KnowledgeMessages as M } from "../../../messages.ts"
import {
  type EndInput,
  type Feeding,
  type Home,
  type InboxItem,
  KnowledgePlugin,
  type KnowledgeRpcs,
  type Ontology,
  ontologyIssues,
  type Rename,
  type Suggestion,
  type ThingInput,
  typeNamed,
} from "../../../shared/index.ts"
import type { Base, Changes, EndWrite, NotWritten, OntologyFile, Writing } from "../../ports.ts"
import { LOOKED_AT } from "./base.ts"

/** The handlers of the graph's calls: the rest of the group is the agent's. */
type Handlers = Pick<
  RpcGroup.HandlersFrom<RpcGroup.Rpcs<typeof KnowledgeRpcs>>,
  | "WatchHome"
  | "PreviewOntology"
  | "SaveOntology"
  | "ListThings"
  | "WatchThing"
  | "ListAround"
  | "SaveThing"
  | "RemoveThing"
  | "SaveRelation"
  | "RemoveRelation"
  | "AddTargets"
  | "UndoBatch"
>

/** What the agent's side says on the home page, and what a save of the ontology tells it. */
export interface AgentPart {
  readonly suggestions: Watched<ReadonlyArray<Suggestion>>
  readonly inbox: Watched<ReadonlyArray<InboxItem>>
  readonly feeding: Watched<Feeding | null>
  readonly afterSave: (draft: string | null) => Effect.Effect<void>
}
interface Watched<A> {
  readonly now: Effect.Effect<A>
  readonly changes: Stream.Stream<unknown>
}

/** What I write from a page: mine, learned nowhere but from me. */
const BY_ME: Writing = { by: "me", session: null, source: null, trust: "own" }

const NOTHING: Changes = { things: [], relations: [], summaries: [], targets: [], remove: [] }

const same = <A>(a: A, b: A): boolean => JSON.stringify(a) === JSON.stringify(b)

const endOf = (end: EndInput): EndWrite =>
  end._tag === "Thing" ? { id: end.id } : { ref: end.ref }

/** What my write is refused for, its places those of the form I filled: `title`, `fields.role`. */
const refusedOf = ({ refused }: NotWritten): Refused =>
  refused.issues === undefined
    ? refused
    : new Refused({
        message: refused.message,
        issues: refused.issues.map((issue): Issue => {
          const at = issue.at?.replace(/^\w+\.\d+(\.|$)/, "")
          const { at: _, ...rest } = issue
          return at === undefined || at === "" ? rest : { ...rest, at }
        }),
      })

/** What the pages read and write of the base and of its ontology. */
export const makeHandlers = (parts: {
  readonly file: OntologyFile
  readonly base: Base
  readonly agent: AgentPart
}) =>
  Effect.gen(function* () {
    const { file, base, agent } = parts
    const settings = yield* PluginSettings

    const homeNow = Effect.gen(function* () {
      const origin = yield* base.origin
      const { writesAlone } = yield* settings.read(KnowledgePlugin.settings)
      return {
        ...(yield* base.home),
        ontology: yield* file.now,
        suggestions: yield* agent.suggestions.now,
        inbox: yield* agent.inbox.now,
        feeding: yield* agent.feeding.now,
        writesAlone: writesAlone.includes(origin),
        origin,
      } satisfies Home
    })
    const told = (streams: ReadonlyArray<Stream.Stream<unknown>>) =>
      Stream.mergeAll(streams, { concurrency: "unbounded" }).pipe(Stream.debounce("100 millis"))
    /** One for every page open on it: each look asks Neo4j. */
    const home = yield* told([
      Stream.tick(LOOKED_AT),
      base.changes,
      file.changes,
      settings.changes,
      agent.suggestions.changes,
      agent.inbox.changes,
      agent.feeding.changes,
    ]).pipe(
      Stream.mapEffect(() => homeNow),
      Stream.changesWith(same),
      Stream.share({ capacity: 1, strategy: "sliding", replay: 1 }),
    )

    const write = (changes: Partial<Changes>) =>
      Effect.mapError(base.write(BY_ME, { ...NOTHING, ...changes }), refusedOf)

    const saveOntology = Effect.fn("knowledge.SaveOntology")(function* (asked: {
      readonly document: Ontology
      readonly base: string | null
      readonly renames: ReadonlyArray<Rename>
      readonly draft: string | null
    }) {
      const { document, draft } = asked
      const issues = ontologyIssues(document)
      if (issues.length > 0) {
        return yield* new Refused({ message: M.text("ontology.invalid"), issues })
      }
      const before = yield* file.now
      if (before.digest !== asked.base) {
        return yield* new Refused({ message: M.text("ontology.changed") })
      }
      const renames = asked.renames.filter(({ from, to }) => from !== to)
      for (const { what, from, to } of renames) {
        if (!hasName(before.document, what, from) || !hasName(document, what, to)) {
          return yield* new Refused({ message: M.text("ontology.badRename", { from, to }) })
        }
      }
      // The things first: a base that cannot follow keeps the ontology as it is. Without a
      // password there is no base to rename anything in.
      const state = renames.length === 0 ? null : yield* Stream.runHead(base.state)
      const follows =
        state !== null && Option.getOrNull(state)?._tag !== "NotConnected" ? renames : []
      yield* base.rename(follows)
      const saved = yield* file
        .save(document, asked.base)
        .pipe(
          Effect.tapError(() =>
            Effect.ignore(
              base.rename(follows.map(({ what, from, to }) => ({ what, from: to, to: from }))),
            ),
          ),
        )
      yield* agent.afterSave(draft)
      return saved
    })

    return {
      WatchHome: () => home,
      PreviewOntology: ({ document, renames }) => base.preview(document, renames),
      SaveOntology: saveOntology,
      ListThings: ({ words, type, only, after }) =>
        words.trim() === ""
          ? Effect.map(base.list({ type, only, after }), (found) => ({ ...found, meaning: true }))
          : Effect.map(base.search({ words, type, limit: SEARCHED }), (found) => ({
              ...found,
              total: found.things.length,
            })),
      WatchThing: ({ id }) =>
        told([Stream.tick(LOOKED_AT), base.changes]).pipe(
          Stream.mapEffect(() => base.page(id)),
          Stream.changesWith(same),
        ),
      ListAround: ({ id, steps }) => base.around(id, steps),
      SaveThing: Effect.fn("knowledge.SaveThing")(function* ({
        id,
        thing,
      }: {
        readonly id: string | null
        readonly thing: ThingInput
      }) {
        const before = id === null ? null : yield* base.thing(id)
        const { ids } = yield* write({
          things: [
            {
              id,
              as: null,
              ...thing,
              title: thing.title.trim(),
              // The summary Claude made says nothing true of a text I changed.
              summary: before !== null && before.text === thing.text ? before.summary : null,
              quote: null,
            },
          ],
        })
        return ids[0] ?? ""
      }),
      RemoveThing: ({ id }) => Effect.asVoid(write({ remove: [id] })),
      SaveRelation: ({ name, from, to }) =>
        Effect.gen(function* () {
          const { relations } = yield* write({
            relations: [{ name, from: endOf(from), to: endOf(to), quote: null }],
          })
          const [relation] = relations
          return relation ?? (yield* new Refused({ message: M.text("refused.unknown") }))
        }),
      RemoveRelation: ({ id }) => Effect.asVoid(write({ remove: [id] })),
      AddTargets: ({ refs }: { readonly refs: ReadonlyArray<TargetRef> }) =>
        Effect.map(write({ targets: refs }), ({ batch }) => batch.added),
      UndoBatch: (what) =>
        base.undo(what._tag === "Batch" ? { batch: what.id } : { session: what.session }),
    } satisfies Handlers
  })

/** How many things a search of mine gives: a page of them, more than Claude reads. */
const SEARCHED = 50

const hasName = (ontology: Ontology | null, what: Rename["what"], name: string): boolean =>
  ontology !== null &&
  (what === "type"
    ? typeNamed(ontology, name) !== undefined
    : ontology.relations.some((one) => one.name === name))
