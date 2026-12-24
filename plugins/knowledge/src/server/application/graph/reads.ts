import type { Refused, TargetRef } from "@daive/sdk/contracts"
import { Catalog, type PluginSettings } from "@daive/sdk/server"
import { Effect } from "effect"
import {
  CONTRADICTS,
  type Found,
  type Graph,
  type Home,
  LIMITS,
  type Ontology,
  type OntologyPreview,
  ontologyIssues,
  type Rename,
  relationIssues,
  type Thing,
  type ThingPage,
} from "../../../shared/index.ts"
import type { Embeddings } from "../../adapters/ollama.ts"
import {
  type Held,
  heldOf,
  idOfTarget,
  issuesOf,
  keyOf,
  relationOf,
  rowOf,
  thingOf,
  titleOf,
  typeOfLabels,
} from "../../domain/record.ts"
import { type Edge, type Hit, type Node, STATEMENTS } from "../../domain/statements.ts"
import { CLOSE, foldTitle, joinRanks, meant, type Scored, wordsQuery } from "../../domain/words.ts"
import type { Base, OntologyFile } from "../../ports.ts"
import { readEmbeddings } from "../settings.ts"
import type { Access } from "./access.ts"

/** How many answers of each kind of search are joined. */
const CANDIDATES = 50
/** How many titles are compared with that of a new thing. */
const TITLES = 20
/** How many things a new one may be told to be close to. */
const MOST_CLOSE = 5
/** The latest things of the home page. */
const LATEST = 12
/** How long a search waits for the embedding of what was typed: past it, it goes by words. */
const EMBEDDING_WAIT = "8 seconds"
/** How long what no longer fits is not looked at again when Daive itself changed nothing. */
const JUDGED = "2 minutes"

/** Everything read in the base, but the query Claude writes itself. */
export type Reads = Pick<
  Base,
  | "counts"
  | "search"
  | "list"
  | "find"
  | "thing"
  | "page"
  | "around"
  | "goingWith"
  | "known"
  | "close"
  | "preview"
> & {
  /** The relations that go with `ids`, `held` among them the things the base has. */
  readonly going: (
    ontology: Ontology,
    ids: ReadonlyArray<string>,
    held: ReadonlyMap<string, Held>,
  ) => Effect.Effect<ReadonlyArray<Edge>, Refused>
  /** The things of these ids, those the base has. */
  readonly held: (
    ontology: Ontology,
    ids: ReadonlyArray<string>,
  ) => Effect.Effect<ReadonlyMap<string, Held>, Refused>
  /** What the home page says of a base that answers. */
  readonly overview: Effect.Effect<
    Pick<Home, "counts" | "latest" | "contradictions" | "misfits">,
    Refused
  >
  /** Whether searches compare by meaning now. */
  readonly meaning: Effect.Effect<boolean>
  /** The base changed: what no longer fits is looked at again. */
  readonly changed: Effect.Effect<void>
}

export const makeReads = (parts: {
  readonly access: Access
  readonly file: OntologyFile
  readonly embeddings: Embeddings
}): Effect.Effect<Reads, never, Catalog | PluginSettings> =>
  Effect.gen(function* () {
    const { access, file, embeddings } = parts
    const { run } = access
    const catalog = yield* Catalog
    const context = yield* Effect.context<PluginSettings>()

    /** The embedding of `text` and its model, or `null` when there is none to ask. */
    const embeddingOf = (text: string) =>
      Effect.gen(function* () {
        const at = yield* readEmbeddings
        if (at === null) return null
        const [vector] = yield* embeddings.of(at, [text])
        return vector === undefined ? null : { vector, model: at.model }
      }).pipe(
        Effect.timeoutOrElse({ duration: EMBEDDING_WAIT, orElse: () => Effect.succeed(null) }),
        Effect.orElseSucceed(() => null),
        Effect.provide(context),
      )

    /** The things of `nodes`, those Daive can name. */
    const heldIn = (nodes: ReadonlyArray<Node>, ontology: Ontology): ReadonlyArray<Held> =>
      nodes.flatMap((node) => {
        const held = heldOf(node, ontology)
        return held === null ? [] : [held]
      })

    const held: Reads["held"] = (ontology, ids) =>
      ids.length === 0
        ? Effect.succeed(new Map())
        : Effect.map(
            run(STATEMENTS.things, {
              keys: [...new Set(ids)].map((id) => keyOf(ontology.base, id)),
            }),
            (nodes) => new Map(heldIn(nodes, ontology).map((one) => [one.id, one])),
          )

    /** The rows of `ids`, in their order. */
    const rows = (ontology: Ontology, ids: ReadonlyArray<string>) =>
      Effect.map(held(ontology, ids), (all) =>
        ids.flatMap((id) => {
          const one = all.get(id)
          return one === undefined ? [] : [rowOf(one, ontology)]
        }),
      )

    /** What each thing says that the ontology judges, kept a while: it is the whole base. */
    const [judged, changed] = yield* Effect.cachedInvalidateWithTTL(
      Effect.flatMap(file.usable, ({ base }) => run(STATEMENTS.judged, { base })),
      JUDGED,
    )
    const judgedNow = Effect.tapError(judged, () => changed)

    const misfits = Effect.gen(function* () {
      const ontology = yield* file.usable
      return heldIn(yield* judgedNow, ontology).flatMap((one) =>
        issuesOf(one, ontology).length === 0 ? [] : [one.id],
      )
    })

    /** What the full text finds of `typed`, the best first. */
    const byWords = (base: string, type: string | null, typed: string, limit: number) => {
      const query = wordsQuery(typed)
      return query === null
        ? Effect.succeed<ReadonlyArray<Hit>>([])
        : access.ready.pipe(
            Effect.andThen(run(STATEMENTS.byWords, { base, type, query, limit })),
            // Its index may have gone since it was made.
            Effect.tapError(() => access.doubt),
          )
    }

    const byMeaning = (base: string, type: string | null, typed: string, limit: number) =>
      Effect.gen(function* () {
        const asked = yield* embeddingOf(typed)
        return asked === null
          ? null
          : yield* run(STATEMENTS.byMeaning, { base, type, ...asked, limit })
      })

    const search = Effect.fn("knowledge.Base.search")(function* (query: {
      readonly words: string
      readonly type: string | null
      readonly limit: number
    }) {
      const ontology = yield* file.usable
      yield* access.connected
      const { base } = ontology
      const { type } = query
      const words = query.words.trim()
      const [named, worded, similar] = yield* Effect.all(
        [
          run(STATEMENTS.find, { base, end: words }),
          byWords(base, type, words, CANDIDATES),
          byMeaning(base, type, words, CANDIDATES),
        ],
        { concurrency: "unbounded" },
      )
      const ranked = joinRanks([worded, meant(similar ?? [])])
      const things = yield* rows(
        ontology,
        // What it names whole comes first, whatever else is close to it.
        [...new Set([...named.map(({ id }) => id), ...ranked])].slice(0, query.limit + 1),
      )
      return {
        things: things.filter((one) => type === null || one.type === type).slice(0, query.limit),
        meaning: similar !== null,
      } satisfies Found
    })

    const list = Effect.fn("knowledge.Base.list")(function* (query: {
      readonly type: string | null
      readonly only: "contradictions" | "misfits" | null
      readonly after: number
    }) {
      const ontology = yield* file.usable
      const { type, only, after } = query
      if (only === "misfits") {
        const all = heldIn(yield* judgedNow, ontology)
        const ids = (yield* misfits).filter(
          (id) => type === null || all.find((one) => one.id === id)?.type === type,
        )
        return {
          things: yield* rows(ontology, ids.slice(after, after + LIMITS.page)),
          total: ids.length,
        }
      }
      const [page] = yield* run(STATEMENTS.list, {
        base: ontology.base,
        type,
        contradicted: only === "contradictions",
        written: false,
        after,
        end: after + LIMITS.page,
      })
      return {
        things: heldIn(page?.things ?? [], ontology).map((one) => rowOf(one, ontology)),
        total: page?.total ?? 0,
      }
    })

    const find = Effect.fn("knowledge.Base.find")(function* (end: string) {
      const { base } = yield* file.usable
      const asked = end.trim()
      const [direct] = yield* run(STATEMENTS.find, { base, end: asked })
      if (direct !== undefined) return direct.id
      // A reference its tool writes another way: a URL with a tab of the page in it.
      const targets = yield* catalog.parse(asked)
      const has = yield* known(targets.map(({ ref }) => ref))
      return targets.map(({ ref }) => idOfTarget(ref)).find((id) => has.has(id)) ?? null
    })

    const known = Effect.fn("knowledge.Base.known")(function* (refs: ReadonlyArray<TargetRef>) {
      const ontology = yield* file.usable
      return new Set((yield* held(ontology, refs.map(idOfTarget))).keys())
    })

    const thing = Effect.fn("knowledge.Base.thing")(function* (id: string) {
      const ontology = yield* file.usable
      const one = (yield* held(ontology, [id])).get(id)
      return one === undefined ? null : thingOf(one, ontology)
    })

    const around = Effect.fn("knowledge.Base.around")(function* (id: string, steps: 1 | 2) {
      const ontology = yield* file.usable
      const { base } = ontology
      const next = (ids: ReadonlyArray<string>, limit: number) =>
        Effect.map(
          run(STATEMENTS.neighbours, { base, keys: ids.map((one) => keyOf(base, one)), limit }),
          (found) => found.map((one) => one.id),
        )
      // One more than is given tells that there were more.
      const near = [id, ...(yield* next([id], LIMITS.around))]
      const all =
        steps === 1 || near.length > LIMITS.around
          ? near
          : [...near, ...(yield* next(near, LIMITS.around + 1 - near.length))]
      const ids = all.slice(0, LIMITS.around)
      const edges: ReadonlyArray<Edge> = yield* run(STATEMENTS.relations, {
        base,
        keys: ids.map((one) => keyOf(base, one)),
        among: true,
      })
      return {
        things: yield* rows(ontology, ids),
        relations: edges.map((edge) => relationOf(edge, ontology)),
        cut: all.length > ids.length,
      } satisfies Graph
    })

    const going: Reads["going"] = ({ base }, ids, held) =>
      Effect.gen(function* () {
        const things = ids.filter((id) => held.has(id))
        const others = ids.filter((id) => !held.has(id))
        const edges = [
          ...(things.length === 0
            ? []
            : yield* run(STATEMENTS.relations, {
                base,
                keys: things.map((id) => keyOf(base, id)),
                among: false,
              })),
          ...(others.length === 0
            ? []
            : yield* run(STATEMENTS.relationsById, { base, ids: others })),
        ]
        return [...new Map(edges.map((edge) => [edge.id, edge])).values()]
      })

    const goingWith = Effect.fn("knowledge.Base.goingWith")(function* (ids: ReadonlyArray<string>) {
      const ontology = yield* file.usable
      const edges = yield* going(ontology, ids, yield* held(ontology, ids))
      const ends = yield* held(
        ontology,
        edges.flatMap(({ from, to }) => [from, to]),
      )
      const nameOf = (id: string) => {
        const one = ends.get(id)
        return one === undefined ? id : titleOf(one)
      }
      return edges.map((edge) => ({
        relation: relationOf(edge, ontology),
        from: nameOf(edge.from),
        to: nameOf(edge.to),
      }))
    })

    const page = Effect.fn("knowledge.Base.page")(function* (id: string) {
      const one: Thing | null = yield* thing(id)
      if (one === null) return null
      const graph = yield* around(id, 1)
      return {
        thing: one,
        around: graph,
        contradicts: [
          ...new Set(
            graph.relations.flatMap(({ name, from, to }) =>
              name !== CONTRADICTS ? [] : from === id ? [to] : to === id ? [from] : [],
            ),
          ),
        ],
      } satisfies ThingPage
    })

    const close = Effect.fn("knowledge.Base.close")(function* (type: string, text: string) {
      const { base } = yield* file.usable
      const title = text.split("\n")[0] ?? ""
      const folded = foldTitle(title)
      const [titled, similar] = yield* Effect.all(
        [byWords(base, type, title, TITLES), byMeaning(base, type, text, MOST_CLOSE)],
        { concurrency: "unbounded" },
      )
      const found: ReadonlyArray<Scored & Hit> = [
        ...titled.filter((hit) => folded !== "" && foldTitle(String(hit.title ?? "")) === folded),
        ...(similar ?? []).filter(({ score }) => score >= CLOSE),
      ]
      return found
        .filter((hit, at) => found.findIndex(({ id }) => id === hit.id) === at)
        .slice(0, MOST_CLOSE)
        .map(({ id, title: said }) => ({ id, title: String(said ?? id) }))
    })

    const counts = Effect.fn("knowledge.Base.counts")(function* () {
      const ontology = yield* file.usable
      const { base } = ontology
      const things = yield* run(STATEMENTS.countThings, { base })
      const relations = yield* run(STATEMENTS.countRelations, { base })
      return {
        types: totals(things.map(({ labels, count }) => [typeOfLabels(labels, ontology), count])),
        relations: totals(relations.map(({ name, count }) => [name, count])),
      }
    })

    const overview = Effect.gen(function* () {
      const ontology = yield* file.usable
      const { base } = ontology
      const things = yield* run(STATEMENTS.countThings, { base })
      const range = { base, type: null, after: 0 }
      const [latest] = yield* run(STATEMENTS.list, {
        ...range,
        contradicted: false,
        written: true,
        end: LATEST,
      })
      const [contradicted] = yield* run(STATEMENTS.list, {
        ...range,
        contradicted: true,
        written: false,
        end: 0,
      })
      return {
        counts: totals(things.map(({ labels, count }) => [typeOfLabels(labels, ontology), count])),
        latest: heldIn(latest?.things ?? [], ontology).map((one) => rowOf(one, ontology)),
        contradictions: contradicted?.total ?? 0,
        misfits: (yield* misfits).length,
      }
    })

    const preview = Effect.fn("knowledge.Base.preview")(function* (
      document: Ontology,
      renames: ReadonlyArray<Rename>,
    ) {
      const issues = ontologyIssues(document)
      if (issues.length > 0) return { issues, misfits: [], unread: false }
      const { base } = document
      const nameNow = (what: Rename["what"], name: string) =>
        renames.find((one) => one.what === what && one.from === name)?.to ?? name
      const typeNow = (labels: ReadonlyArray<string>) =>
        typeOfLabels(
          labels.map((label) => nameNow("type", label)),
          document,
        )
      return yield* Effect.gen(function* () {
        const nodes = yield* run(STATEMENTS.judged, { base })
        const relations = yield* run(STATEMENTS.countRelations, { base })
        const found = new Map<string, OntologyPreview["misfits"][number]>()
        const add = (name: string, count: number, wrong: OntologyPreview["issues"]) => {
          const [issue] = wrong
          if (issue === undefined) return
          const before = found.get(name)
          found.set(
            name,
            before === undefined
              ? { name, count, issue }
              : { ...before, count: before.count + count },
          )
        }
        for (const node of nodes) {
          const type = typeNow(node.labels)
          const one = heldOf(node, document)
          if (one !== null) add(type, 1, issuesOf({ ...one, type }, document))
        }
        for (const { name: had, from, to, count } of relations) {
          const name = nameNow("relation", had)
          const ends = { from: typeNow(from), to: typeNow(to) }
          add(name, count, relationIssues(document, { name, ...ends }))
        }
        return { issues: [], misfits: [...found.values()], unread: false }
      }).pipe(Effect.orElseSucceed(() => ({ issues: [], misfits: [], unread: true })))
    })

    return {
      counts: counts(),
      search,
      list,
      find,
      known,
      thing,
      page,
      around,
      goingWith,
      going,
      close,
      preview,
      held,
      overview,
      meaning: Effect.gen(function* () {
        const at = yield* readEmbeddings
        return at !== null && (yield* embeddings.ready(at))
      }).pipe(
        Effect.orElseSucceed(() => false),
        Effect.provide(context),
      ),
      changed,
    }
  })

/** The counts of the same name together. */
const totals = (
  counted: ReadonlyArray<readonly [string, number]>,
): Readonly<Record<string, number>> => {
  const all: Record<string, number> = {}
  for (const [name, count] of counted) all[name] = (all[name] ?? 0) + count
  return all
}
