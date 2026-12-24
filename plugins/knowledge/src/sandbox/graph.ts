import { Value } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { CONTRADICTS, THING_LABEL } from "../shared/index.ts"

/**
 * What the plugin's statements do, by their names, on a graph held as data: no Cypher is read. Each
 * does what the real Neo4j does with its text: `test/fake.test.ts` sends the same ones to both.
 */

type Props = Readonly<Record<string, Value>>
const Props = Schema.Record(Schema.String, Value)

/** A node, whose key is its `daive_key`. */
const FakeNode = Schema.Struct({ labels: Schema.Array(Schema.String), props: Props })
type FakeNode = typeof FakeNode.Type

/** A relation, its ends by their keys. */
const FakeEdge = Schema.Struct({
  name: Schema.String,
  from: Schema.String,
  to: Schema.String,
  props: Props,
})
type FakeEdge = typeof FakeEdge.Type

export const FakeGraph = Schema.Struct({
  nodes: Schema.Array(FakeNode),
  edges: Schema.Array(FakeEdge),
})
export type FakeGraph = typeof FakeGraph.Type

type Row = Readonly<Record<string, unknown>>

/** What a statement did: its rows and the graph it left, or the code Neo4j refuses it with. */
export type Played =
  | { readonly rows: ReadonlyArray<Row>; readonly graph: FakeGraph }
  | { readonly code: string }

export const CODES = {
  accessMode: "Neo.ClientError.Statement.AccessMode",
  arithmetic: "Neo.ClientError.Statement.ArithmeticError",
  constraint: "Neo.ClientError.Schema.ConstraintValidationFailed",
} as const

const text = (value: Value | undefined): string => (typeof value === "string" ? value : "")
const keyOf = ({ props }: FakeNode): string => text(props.daive_key)
const atOf = (props: Props): number => Number(props.daive_at ?? 0)
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
const latest = (a: FakeNode, b: FakeNode): number =>
  atOf(b.props) - atOf(a.props) || compare(text(a.props.daive_id), text(b.props.daive_id))

/** `props` with `added`; a `null` takes a property away. */
export const merged = (props: Props, added: Props): Props =>
  Object.fromEntries(Object.entries({ ...props, ...added }).filter(([, value]) => value !== null))

const cosine = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): number => {
  const dot = (x: ReadonlyArray<number>, y: ReadonlyArray<number>) =>
    x.reduce((sum, value, at) => sum + value * (y[at] ?? 0), 0)
  return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b))
}

/** Neo4j gives a relation no id of Daive's when a hand made it: what stands for its `elementId`. */
const edgeId = ({ name, from, to, props }: FakeEdge): string =>
  text(props.daive_id) || `5:${from}:${name}:${to}`

/** `node`, the properties `hidden` said to be there without what they hold. */
const shown = ({ labels, props }: FakeNode, hidden: ReadonlyArray<string> = []): Row => ({
  labels,
  props: {
    ...props,
    ...Object.fromEntries(["daive_embedding", ...hidden].map((name) => [name, null])),
  },
})

const hasType = ({ labels }: FakeNode, type: string | null): boolean =>
  type === null || labels.includes(type)

/** `rows` counted by what each says. */
const counted = (rows: ReadonlyArray<Row>): ReadonlyArray<Row> => {
  const counts = new Map<string, { readonly row: Row; count: number }>()
  for (const row of rows) {
    const key = JSON.stringify(row)
    const known = counts.get(key)
    if (known === undefined) counts.set(key, { row, count: 1 })
    else known.count += 1
  }
  return [...counts.values()].map(({ row, count }) => ({ ...row, count }))
}

interface Renamed {
  readonly from: string
  readonly to: string
}
const nameNow = (all: ReadonlyArray<Renamed>, name: string): string =>
  all.find((one) => one.from === name)?.to ?? name

const readOnly =
  <P>(rows: (graph: FakeGraph, params: P) => ReadonlyArray<Row>) =>
  (graph: FakeGraph, params: object): Played => ({ rows: rows(graph, params as P), graph })

const changing =
  <P>(change: (graph: FakeGraph, params: P) => Played) =>
  (graph: FakeGraph, params: object): Played =>
    change(graph, params as P)

/** Reads the things of a base, in the order they were made. */
const inBase = ({ nodes }: FakeGraph, base: string): ReadonlyArray<FakeNode> =>
  nodes.filter(({ props }) => props.daive_base === base)

const nodesOf = ({ nodes }: FakeGraph): ReadonlyMap<string, FakeNode> =>
  new Map(nodes.map((node) => [keyOf(node), node]))

/** The relations `kept` keeps, between two things of `base`, as a statement gives them. */
const edgeRows = (
  graph: FakeGraph,
  base: string,
  kept: (edge: FakeEdge) => boolean,
): ReadonlyArray<Row> => {
  const nodes = nodesOf(graph)
  return graph.edges.filter(kept).flatMap((edge) => {
    const [from, to] = [nodes.get(edge.from), nodes.get(edge.to)]
    if (from?.props.daive_base !== base || to?.props.daive_base !== base) return []
    return [
      {
        id: edgeId(edge),
        name: edge.name,
        from: from.props.daive_id,
        fromLabels: from.labels,
        to: to.props.daive_id,
        toLabels: to.labels,
        at: edge.props.daive_at ?? atOf(from.props),
        props: edge.props,
      },
    ]
  })
}

const write = changing<{
  readonly base: string
  readonly seen: ReadonlyArray<{ readonly key: string; readonly at: number }>
  readonly links: ReadonlyArray<{
    readonly id: string
    readonly name: string
    readonly from: string
    readonly to: string
    readonly at: number
  }>
  readonly cut: ReadonlyArray<string>
  readonly gone: ReadonlyArray<string>
  readonly things: ReadonlyArray<{
    readonly key: string
    readonly was: string | null
    readonly type: string
    readonly set: Props
  }>
  readonly relations: ReadonlyArray<{
    readonly id: string
    readonly name: string
    readonly from: string
    readonly to: string
    readonly set: Props
  }>
}>((graph, { seen, links, cut, gone, things, relations }) => {
  const nodes = new Map(nodesOf(graph))
  const isMoved = ({ key, at }: { readonly key: string; readonly at: number }) => {
    const node = nodes.get(key)
    return at !== (node === undefined ? -1 : atOf(node.props))
  }
  const edges = graph.edges.filter((edge) => !cut.includes(edgeId(edge)))
  const isLinkMoved = ({ id, name, from, to, at }: (typeof links)[number]) => {
    const isPair = (one: FakeEdge) => one.name === name && one.from === from && one.to === to
    if (at === -1) return edges.some(isPair)
    const edge = graph.edges.find((one) => isPair(one) && edgeId(one) === id)
    return at !== (edge?.props.daive_at ?? atOf(nodes.get(from)?.props ?? {})) || edge === undefined
  }
  if (seen.some(isMoved) || links.some(isLinkMoved)) return { code: CODES.arithmetic }
  if (edges.some(({ from, to }) => gone.includes(from) || gone.includes(to))) {
    return { code: CODES.constraint }
  }
  for (const key of gone) nodes.delete(key)
  if (things.some(({ key, was }) => was === null && nodes.has(key))) {
    return { code: CODES.constraint }
  }
  for (const { key, was, type, set } of things) {
    const node = nodes.get(key) ?? { labels: [THING_LABEL], props: { daive_key: key } }
    const labels = node.labels.filter((label) => label !== was && label !== type)
    nodes.set(key, { labels: [...labels, type], props: merged(node.props, set) })
  }
  for (const { id, name, from, to, set } of relations) {
    const at = edges.findIndex((one) => edgeId(one) === id)
    const props = merged(edges[at]?.props ?? {}, set)
    edges.splice(at < 0 ? edges.length : at, 1, { name, from, to, props })
  }
  return { rows: [{ written: 1 }], graph: { nodes: [...nodes.values()], edges } }
})

/** What each statement does, by the name its text starts with (`daive:<name>`). */
const STATEMENTS: Readonly<Record<string, (graph: FakeGraph, params: object) => Played>> = {
  components: readOnly(() => [{ version: "2026.11.0", edition: "community" }]),
  cosine: readOnly(() => [{ one: 1 }]),
  // Sent as a read only, for Neo4j to refuse it.
  probe: () => ({ code: CODES.accessMode }),
  "key-constraint": readOnly(() => []),
  "words-index": readOnly(() => []),
  "indexes-ready": readOnly(() => []),

  things: readOnly<{ readonly keys: ReadonlyArray<string> }>((graph, { keys }) => {
    const nodes = nodesOf(graph)
    return keys.flatMap((key) => {
      const node = nodes.get(key)
      return node === undefined ? [] : [shown(node)]
    })
  }),
  list: readOnly<{
    readonly base: string
    readonly type: string | null
    readonly contradicted: boolean
    readonly written: boolean
    readonly after: number
    readonly end: number
  }>((graph, { base, type, contradicted, written, after, end }) => {
    const disputed = new Set(
      graph.edges.flatMap(({ name, from, to }) => (name === CONTRADICTS ? [from, to] : [])),
    )
    const found = inBase(graph, base)
      .filter(
        (node) =>
          hasType(node, type) &&
          (!written || node.props.daive_target === undefined) &&
          (!contradicted || disputed.has(keyOf(node))),
      )
      .toSorted(latest)
    return [{ total: found.length, things: found.slice(after, end).map((one) => shown(one)) }]
  }),
  judged: readOnly<{ readonly base: string }>((graph, { base }) =>
    inBase(graph, base)
      .toSorted(latest)
      .map((node) => shown(node, ["daive_words", "daive_quote", "text", "summary"])),
  ),
  "count-things": readOnly<{ readonly base: string }>((graph, { base }) =>
    counted(inBase(graph, base).map(({ labels }) => ({ labels }))),
  ),
  "count-relations": readOnly<{ readonly base: string }>((graph, { base }) =>
    counted(
      edgeRows(graph, base, () => true).map(({ name, fromLabels, toLabels }) => ({
        name,
        from: fromLabels,
        to: toLabels,
      })),
    ),
  ),
  find: readOnly<{ readonly base: string; readonly end: string }>((graph, { base, end }) => {
    const all = inBase(graph, base).toSorted((a, b) => atOf(b.props) - atOf(a.props))
    const found =
      all.find(({ props }) => props.daive_id === end) ??
      all.find(({ props }) => props.url === end) ??
      all.find(({ props }) => text(props.label).toLowerCase() === end.toLowerCase())
    return found === undefined ? [] : [{ id: found.props.daive_id }]
  }),
  neighbours: readOnly<{
    readonly base: string
    readonly keys: ReadonlyArray<string>
    readonly limit: number
  }>((graph, { base, keys, limit }) => {
    const ranks = new Map<string, number>()
    for (const { name, from, to } of graph.edges) {
      for (const [one, other] of [
        [from, to],
        [to, from],
      ] as const) {
        if (!keys.includes(one) || keys.includes(other)) continue
        ranks.set(other, Math.min(ranks.get(other) ?? 1, name === CONTRADICTS ? 0 : 1))
      }
    }
    const rankOf = (node: FakeNode) => ranks.get(keyOf(node)) ?? 1
    return inBase(graph, base)
      .filter((node) => ranks.has(keyOf(node)))
      .toSorted((a, b) => rankOf(a) - rankOf(b) || latest(a, b))
      .slice(0, limit)
      .map(({ props }) => ({ id: props.daive_id }))
  }),
  relations: readOnly<{
    readonly base: string
    readonly keys: ReadonlyArray<string>
    readonly among: boolean
  }>((graph, { base, keys, among }) =>
    edgeRows(graph, base, ({ from, to }) =>
      among ? keys.includes(from) && keys.includes(to) : keys.includes(from) || keys.includes(to),
    ),
  ),
  "relations-by-id": readOnly<{ readonly base: string; readonly ids: ReadonlyArray<string> }>(
    (graph, { base, ids }) => edgeRows(graph, base, (edge) => ids.includes(edgeId(edge))),
  ),
  /** `webhook^2 webhook*`: the word itself counts twice, one that starts with it once; `"eng 7"`: side by side. */
  "by-words": readOnly<{
    readonly base: string
    readonly type: string | null
    readonly query: string
    readonly limit: number
  }>((graph, { base, type, query, limit }) => {
    const asked = query.match(/"[^"]+"|\S+/g) ?? []
    return inBase(graph, base)
      .filter((node) => hasType(node, type))
      .map(({ props }) => {
        const held = text(props.daive_words)
          .toLowerCase()
          .match(/[\p{L}\p{N}_]+/gu)
        const score = asked.reduce((sum, one) => {
          const word = one.replace(/(\^2|\*)$/, "")
          const has = one.startsWith('"')
            ? ` ${held?.join(" ")} `.includes(` ${one.slice(1, -1)} `)
            : one.endsWith("*")
              ? held?.some((other) => other.startsWith(word))
              : held?.includes(word)
          return has === true ? sum + (one.endsWith("^2") ? 2 : 1) : sum
        }, 0)
        return { id: props.daive_id, title: props.title ?? null, score }
      })
      .filter(({ score }) => score > 0)
      .toSorted((a, b) => b.score - a.score)
      .slice(0, limit)
  }),
  "by-meaning": readOnly<{
    readonly base: string
    readonly type: string | null
    readonly model: string
    readonly vector: ReadonlyArray<number>
    readonly limit: number
  }>((graph, { base, type, model, vector, limit }) =>
    inBase(graph, base)
      .flatMap((node) => {
        const { daive_embedding: had, daive_embedded, daive_id: id, title = null } = node.props
        return hasType(node, type) &&
          daive_embedded === model &&
          Array.isArray(had) &&
          had.length === vector.length
          ? [{ id, title, score: cosine(had.map(Number), vector) }]
          : []
      })
      .toSorted((a, b) => b.score - a.score)
      .slice(0, limit),
  ),
  stale: readOnly<{
    readonly base: string
    readonly model: string | null
    readonly limit: number
  }>((graph, { base, model, limit }) =>
    inBase(graph, base)
      .filter((node) => {
        const { daive_id, daive_words, daive_embedded, title, text: said } = node.props
        return (
          keyOf(node) === `${base}/${text(daive_id)}` &&
          (daive_words === undefined ||
            (model !== null && text(daive_embedded) !== model) ||
            !text(daive_words).includes(text(title)) ||
            !text(daive_words).includes(text(said)))
        )
      })
      .slice(0, limit)
      .map((node) => shown(node)),
  ),

  embed: changing<{
    readonly rows: ReadonlyArray<{
      readonly key: string
      readonly had: string
      readonly words: string
      readonly vector: ReadonlyArray<number> | null
      readonly model: string | null
    }>
  }>((graph, { rows }) => {
    let done = 0
    const nodes = graph.nodes.map((node) => {
      const row = rows.find(
        ({ key, had }) => key === keyOf(node) && had === text(node.props.daive_words),
      )
      if (row === undefined) return node
      done += 1
      const { words, vector, model } = row
      return {
        ...node,
        props: merged(node.props, {
          daive_words: words,
          daive_embedded: model,
          daive_embedding: vector,
        }),
      }
    })
    return { rows: [{ done }], graph: { ...graph, nodes } }
  }),
  write,
  rename: changing<{
    readonly base: string
    readonly types: ReadonlyArray<Renamed>
    readonly relations: ReadonlyArray<Renamed>
  }>((graph, { base, types, relations }) => {
    const own = new Set(inBase(graph, base).map(keyOf))
    const renames = ({ name, from, to }: FakeEdge) =>
      own.has(from) && own.has(to) && relations.some((one) => one.from === name)
    const edges = graph.edges.filter((edge) => !renames(edge))
    for (const edge of graph.edges.filter(renames)) {
      edges.push({ ...edge, name: nameNow(relations, edge.name) })
    }
    const nodes = graph.nodes.map((node) =>
      own.has(keyOf(node))
        ? { ...node, labels: [...new Set(node.labels.map((label) => nameNow(types, label)))] }
        : node,
    )
    return { rows: [{ done: 1 }], graph: { nodes, edges } }
  }),
}

/** What Neo4j refuses when it is sent as a read. */
const WRITES: ReadonlySet<string> = new Set([
  "key-constraint",
  "words-index",
  "embed",
  "write",
  "rename",
])

/** Plays the statement `name`; `null`: the plugin has none of that name. */
export const play = (
  graph: FakeGraph,
  name: string,
  params: object,
  access: "READ" | "WRITE",
): Played | null => {
  const statement = STATEMENTS[name]
  if (statement === undefined) return null
  return access === "READ" && WRITES.has(name)
    ? { code: CODES.accessMode }
    : statement(graph, params)
}
