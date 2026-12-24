import { type Value, Value as ValueSchema } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { CONTRADICTS, RELATION_NAME, THING_LABEL, TYPE_NAME } from "../../shared/index.ts"

/**
 * Everything the plugin asks of Neo4j, by name: no other file holds Cypher. A value goes in a
 * parameter, always. The names of types and relations, which Cypher takes in no parameter, are
 * written in the text by `quoted` alone. Each text starts with its name in a comment, by which the
 * sandbox's fake knows it.
 *
 * Every statement reads and changes the nodes `DaiveThing` of one base, and nothing else.
 */

/** One statement: what it is given (`P`), and the rows it answers. */
export interface Statement<P, Row> {
  readonly name: string
  /** `READ`: Neo4j refuses any write it would make. */
  readonly access: "READ" | "WRITE"
  readonly cypher: (params: P) => string
  readonly row: Schema.Codec<Row, unknown>
  /** Only its type is read: what its parameters are. */
  readonly params?: P
}

const statement =
  <P extends object>() =>
  <Row, I>(given: {
    readonly name: string
    readonly access: "READ" | "WRITE"
    readonly cypher: string | ((params: P) => string)
    readonly row: Schema.Codec<Row, I>
  }): Statement<P, Row> => {
    const { name, access, cypher, row } = given
    return {
      name,
      access,
      cypher: (params) =>
        `/* daive:${name} */\n${typeof cypher === "string" ? cypher : cypher(params)}`,
      row: row as Schema.Codec<Row, unknown>,
    }
  }

/** Whether `name` can be written in a statement: what an ontology without an issue holds. */
export const isWritable = (name: string): boolean =>
  (TYPE_NAME.test(name) && name !== THING_LABEL) || RELATION_NAME.test(name)

/** `name` as Cypher writes one. Whoever calls checked it: another name is a defect, never sent. */
const quoted = (name: string): string => {
  if (!isWritable(name)) throw new Error("A name that no ontology may hold")
  return `\`${name}\``
}

/** `then` on the rows whose `field` says `name`. */
const whenIs = (field: string, name: string, then: string): string =>
  `  FOREACH (_ IN CASE WHEN ${field} = '${name}' THEN [1] ELSE [] END | ${then})`

const whenHad = (field: string, name: string, then: string): string =>
  `  FOREACH (_ IN CASE WHEN '${name}' IN ${field} THEN [1] ELSE [] END | ${then})`

/** Each of `names` once, but those no ontology may hold: a label a hand gave a thing stays as it is. */
const named = (names: ReadonlyArray<string>): ReadonlyArray<string> =>
  [...new Set(names)].filter(isWritable).toSorted()

/** The properties of a node or a relation, by name. */
export type Props = Readonly<Record<string, Value>>
const Props = Schema.Record(Schema.String, ValueSchema)

/** A thing as Neo4j gives it, without its embedding. */
export const Node = Schema.Struct({ labels: Schema.Array(Schema.String), props: Props })
export type Node = typeof Node.Type

/** A relation as Neo4j gives it, with what its two ends are. */
export const Edge = Schema.Struct({
  /** Its own, or the one Neo4j gives it when it was made by hand there. */
  id: Schema.String,
  name: Schema.String,
  from: Schema.String,
  fromLabels: Schema.Array(Schema.String),
  to: Schema.String,
  toLabels: Schema.Array(Schema.String),
  /** Epoch ms: when it was written; one made by hand is as old as the thing it leaves. */
  at: Schema.Number,
  props: Props,
})
export type Edge = typeof Edge.Type

/** What a search gives of a thing, the best first. */
export const Hit = Schema.Struct({
  id: Schema.String,
  title: Schema.NullOr(ValueSchema),
  score: Schema.Number,
})
export type Hit = typeof Hit.Type

const Ids = Schema.Struct({ id: Schema.String })
const Labels = Schema.Array(Schema.String)

/** A thing to create or to change: `set` is added to what it has, a `null` taken from it. */
export interface NodeSet {
  readonly key: string
  /** Its type before, `null` for a new one. */
  readonly was: string | null
  readonly type: string
  readonly set: Props
}
/** A relation to create, or to change when `links` says it is there. */
export interface EdgeSet {
  readonly id: string
  readonly name: string
  readonly from: string
  readonly to: string
  readonly set: Props
}

/** A relation a write changes, removes or creates, as it was read. Its ends are in `seen`. */
export interface LinkSeen {
  readonly id: string
  readonly name: string
  readonly from: string
  readonly to: string
  /** Its `at`; -1: the two things must have none of that name, but those this write removes. */
  readonly at: number
}

/** The whole of a write: keys are `daive_key`. */
export interface WriteParams {
  readonly base: string
  /** Every thing it stands on, and the `daive_at` it was read with; -1: it must not be there. */
  readonly seen: ReadonlyArray<{ readonly key: string; readonly at: number }>
  readonly links: ReadonlyArray<LinkSeen>
  /** The relations to remove, by id: each is in `links` too. */
  readonly cut: ReadonlyArray<string>
  /** The things to remove. One that still has a relation makes the whole write fail. */
  readonly gone: ReadonlyArray<string>
  readonly things: ReadonlyArray<NodeSet>
  readonly relations: ReadonlyArray<EdgeSet>
}

export interface Renamed {
  readonly from: string
  readonly to: string
}

const WITHOUT_EMBEDDING = "{.*, daive_embedding: null}"

const idOf = (r: string): string => `coalesce(${r}.daive_id, elementId(${r}))`
const atOf = (r: string): string => `coalesce(${r}.daive_at, startNode(${r}).daive_at, 0)`

const EDGE = `RETURN ${idOf("r")} AS id, type(r) AS name,
  startNode(r).daive_id AS from, labels(startNode(r)) AS fromLabels,
  endNode(r).daive_id AS to, labels(endNode(r)) AS toLabels,
  ${atOf("r")} AS at, properties(r) AS props`

export const STATEMENTS = {
  // ——— The server, and what the base needs ———
  components: statement<{ readonly none?: never }>()({
    name: "components",
    access: "READ",
    cypher: `CALL dbms.components() YIELD name, versions, edition
WITH name, versions, edition WHERE name = 'Neo4j Kernel'
RETURN versions[0] AS version, edition`,
    row: Schema.Struct({ version: Schema.String, edition: Schema.String }),
  }),
  /** Whether this Neo4j compares embeddings: 1. */
  cosine: statement<{ readonly none?: never }>()({
    name: "cosine",
    access: "READ",
    cypher: "RETURN vector.similarity.cosine([1.0, 0.0], [1.0, 0.0]) AS one",
    row: Schema.Struct({ one: Schema.Number }),
  }),
  /** Sent as a read, it must be refused: what a query of Claude's stands on. */
  probe: statement<{ readonly none?: never }>()({
    name: "probe",
    access: "READ",
    cypher: "CREATE (n:DaiveProbe) DELETE n",
    row: Schema.Struct({}),
  }),
  keyConstraint: statement<{ readonly none?: never }>()({
    name: "key-constraint",
    access: "WRITE",
    cypher: `CREATE CONSTRAINT daive_thing_key IF NOT EXISTS
FOR (n:DaiveThing) REQUIRE n.daive_key IS UNIQUE`,
    row: Schema.Struct({}),
  }),
  wordsIndex: statement<{ readonly none?: never }>()({
    name: "words-index",
    access: "WRITE",
    cypher: `CREATE FULLTEXT INDEX daive_words IF NOT EXISTS
FOR (n:DaiveThing) ON EACH [n.daive_words]`,
    row: Schema.Struct({}),
  }),
  /** Waits for the two above to answer. */
  indexesReady: statement<{ readonly none?: never }>()({
    name: "indexes-ready",
    access: "READ",
    cypher: "CALL db.awaitIndexes(10)",
    row: Schema.Struct({}),
  }),

  // ——— Reading ———
  things: statement<{ readonly keys: ReadonlyArray<string> }>()({
    name: "things",
    access: "READ",
    cypher: `UNWIND $keys AS key
MATCH (n:DaiveThing {daive_key: key})
RETURN labels(n) AS labels, n ${WITHOUT_EMBEDDING} AS props`,
    row: Node,
  }),
  /** The latest first. One row, with how many there are in all. */
  list: statement<{
    readonly base: string
    readonly type: string | null
    /** Only what contradicts a thing, or is contradicted. */
    readonly contradicted: boolean
    /** Only what I or Claude wrote, not the copies of my tools. */
    readonly written: boolean
    readonly after: number
    readonly end: number
  }>()({
    name: "list",
    access: "READ",
    cypher: `MATCH (n:DaiveThing {daive_base: $base})
WHERE ($type IS NULL OR $type IN labels(n))
  AND (NOT $written OR n.daive_target IS NULL)
  AND (NOT $contradicted
    OR EXISTS { (n)-[:${CONTRADICTS}]-(:DaiveThing {daive_base: $base}) })
WITH n ORDER BY n.daive_at DESC, n.daive_id
WITH collect(n) AS found
RETURN size(found) AS total,
  [n IN found[$after..$end] | {labels: labels(n), props: n ${WITHOUT_EMBEDDING}}] AS things`,
    row: Schema.Struct({ total: Schema.Number, things: Schema.Array(Node) }),
  }),
  /** What the ontology judges of every thing. */
  judged: statement<{ readonly base: string }>()({
    name: "judged",
    access: "READ",
    cypher: `MATCH (n:DaiveThing {daive_base: $base})
WITH n ORDER BY n.daive_at DESC, n.daive_id
RETURN labels(n) AS labels,
  n {.*, daive_embedding: null, daive_words: null, daive_quote: null, text: null, summary: null}
    AS props`,
    row: Node,
  }),
  countThings: statement<{ readonly base: string }>()({
    name: "count-things",
    access: "READ",
    cypher: `MATCH (n:DaiveThing {daive_base: $base})
RETURN labels(n) AS labels, count(*) AS count`,
    row: Schema.Struct({ labels: Labels, count: Schema.Number }),
  }),
  countRelations: statement<{ readonly base: string }>()({
    name: "count-relations",
    access: "READ",
    cypher: `MATCH (a:DaiveThing {daive_base: $base})-[r]->(b:DaiveThing {daive_base: $base})
RETURN type(r) AS name, labels(a) AS from, labels(b) AS to, count(*) AS count`,
    row: Schema.Struct({ name: Schema.String, from: Labels, to: Labels, count: Schema.Number }),
  }),
  /** What `end` names: an id, a reference (`ENG-7`) or a URL, the surest first. */
  find: statement<{ readonly base: string; readonly end: string }>()({
    name: "find",
    access: "READ",
    cypher: `MATCH (n:DaiveThing {daive_base: $base})
WHERE n.daive_id IS NOT NULL
  AND (n.daive_id = $end OR n.url = $end OR toLower(n.label) = toLower($end))
RETURN n.daive_id AS id
ORDER BY CASE WHEN n.daive_id = $end THEN 0 WHEN n.url = $end THEN 1 ELSE 2 END, n.daive_at DESC
LIMIT 1`,
    row: Ids,
  }),
  /** The things one step from `keys`: what contradicts first, then the latest. */
  neighbours: statement<{
    readonly base: string
    readonly keys: ReadonlyArray<string>
    readonly limit: number
  }>()({
    name: "neighbours",
    access: "READ",
    cypher: `UNWIND $keys AS key
MATCH (c:DaiveThing {daive_key: key})-[r]-(n:DaiveThing {daive_base: $base})
WHERE n.daive_id IS NOT NULL AND NOT n.daive_key IN $keys
WITH n, min(CASE type(r) WHEN '${CONTRADICTS}' THEN 0 ELSE 1 END) AS rank
RETURN n.daive_id AS id
ORDER BY rank, n.daive_at DESC, id
LIMIT $limit`,
    row: Ids,
  }),
  /**
   * The relations of `keys`: with `among`, only those between two of them. One to a node a hand made
   * without an id is not Daive's to read, here nor below.
   */
  relations: statement<{
    readonly base: string
    readonly keys: ReadonlyArray<string>
    readonly among: boolean
  }>()({
    name: "relations",
    access: "READ",
    cypher: `UNWIND $keys AS key
MATCH (c:DaiveThing {daive_key: key})-[r]-(o:DaiveThing {daive_base: $base})
WHERE o.daive_id IS NOT NULL AND (NOT $among OR o.daive_key IN $keys)
WITH DISTINCT r
${EDGE}`,
    row: Edge,
  }),
  relationsById: statement<{ readonly base: string; readonly ids: ReadonlyArray<string> }>()({
    name: "relations-by-id",
    access: "READ",
    cypher: `MATCH (a:DaiveThing {daive_base: $base})-[r]->(b:DaiveThing {daive_base: $base})
WHERE a.daive_id IS NOT NULL AND b.daive_id IS NOT NULL AND ${idOf("r")} IN $ids
${EDGE}`,
    row: Edge,
  }),
  /** `query` is `wordsQuery` of what was asked: never what was typed. */
  byWords: statement<{
    readonly base: string
    readonly type: string | null
    readonly query: string
    readonly limit: number
  }>()({
    name: "by-words",
    access: "READ",
    cypher: `CALL db.index.fulltext.queryNodes('daive_words', $query) YIELD node, score
WHERE node.daive_base = $base AND ($type IS NULL OR $type IN labels(node))
RETURN node.daive_id AS id, node.title AS title, score
ORDER BY score DESC
LIMIT $limit`,
    row: Hit,
  }),
  /** `score` is the cosine, from -1 to 1, exact: no index, so no clash of dimensions. */
  byMeaning: statement<{
    readonly base: string
    readonly type: string | null
    readonly model: string
    readonly vector: ReadonlyArray<number>
    readonly limit: number
  }>()({
    name: "by-meaning",
    access: "READ",
    cypher: `WITH [x IN $vector | toFloat(x)] AS asked
MATCH (n:DaiveThing {daive_base: $base})
WHERE ($type IS NULL OR $type IN labels(n))
  AND n.daive_embedded = $model AND size(n.daive_embedding) = size(asked)
WITH n, 2 * vector.similarity.cosine(n.daive_embedding, asked) - 1 AS score
ORDER BY score DESC
LIMIT $limit
RETURN n.daive_id AS id, n.title AS title, score`,
    row: Hit,
  }),
  /**
   * The things whose embedding is missing or of another model (`model` null: no model to ask), and
   * those whose title or text was changed in Neo4j itself, which their words do not hold.
   */
  stale: statement<{
    readonly base: string
    readonly model: string | null
    readonly limit: number
  }>()({
    name: "stale",
    access: "READ",
    cypher: `MATCH (n:DaiveThing {daive_base: $base})
WHERE n.daive_key = $base + '/' + n.daive_id AND (
  n.daive_words IS NULL
  OR ($model IS NOT NULL AND coalesce(n.daive_embedded, '') <> $model)
  OR NOT n.daive_words CONTAINS coalesce(n.title, '')
  OR NOT n.daive_words CONTAINS coalesce(n.text, ''))
RETURN labels(n) AS labels, n ${WITHOUT_EMBEDDING} AS props
LIMIT $limit`,
    row: Node,
  }),

  // ——— Writing ———
  /** Gives things their words and embeddings, unless their words changed since they were read. */
  embed: statement<{
    readonly rows: ReadonlyArray<{
      readonly key: string
      readonly had: string
      readonly words: string
      readonly vector: ReadonlyArray<number> | null
      readonly model: string | null
    }>
  }>()({
    name: "embed",
    access: "WRITE",
    cypher: `UNWIND $rows AS row
MATCH (n:DaiveThing {daive_key: row.key})
WHERE coalesce(n.daive_words, '') = row.had
SET n.daive_words = row.words, n.daive_embedded = row.model,
  n.daive_embedding = CASE WHEN row.vector IS NULL THEN null
    ELSE [x IN row.vector | toFloat(x)] END
RETURN count(n) AS done`,
    row: Schema.Struct({ done: Schema.Number }),
  }),
  /**
   * A whole write, in one transaction. The division fails it whole when a thing or a relation it
   * stands on moved since it was read. Each thing is locked before it is compared, by a change that
   * changes nothing: of two Daives that write on one at once, the second waits, then sees it moved.
   */
  write: statement<WriteParams>()({
    name: "write",
    access: "WRITE",
    cypher: ({ things, relations }) => {
      const types = named(things.map((one) => one.type))
      const left = named(
        things.flatMap(({ was, type }) => (was === null || was === type ? [] : [was])),
      )
      return `UNWIND $seen AS was
OPTIONAL MATCH (s:DaiveThing {daive_key: was.key})
FOREACH (x IN CASE WHEN s IS NULL THEN [] ELSE [s] END | SET x.daive_key = x.daive_key)
WITH was, s
WITH was.at AS at, CASE WHEN s IS NULL THEN -1 ELSE coalesce(s.daive_at, 0) END AS now
WITH count(CASE WHEN at <> now THEN 1 END) AS moved
UNWIND CASE WHEN size($links) = 0 THEN [null] ELSE $links END AS one
OPTIONAL MATCH (:DaiveThing {daive_key: one.from})-[r]->(:DaiveThing {daive_key: one.to})
WHERE type(r) = one.name
  AND CASE WHEN one.at = -1 THEN NOT ${idOf("r")} IN $cut ELSE ${idOf("r")} = one.id END
WITH moved, one, collect(r) AS found
WITH moved, one, found[0] AS link,
  CASE
    WHEN one IS NULL THEN 0
    WHEN one.at = -1 THEN size(found)
    WHEN size(found) = 1 AND ${atOf("(found[0])")} = one.at THEN 0
    ELSE 1
  END AS off
WITH moved, sum(off) AS off, collect({id: one.id, at: one.at, link: link}) AS links
WITH 1 / CASE moved + off WHEN 0 THEN 1 ELSE 0 END AS written,
  [x IN links WHERE x.link IS NOT NULL] AS links
OPTIONAL MATCH (g:DaiveThing {daive_base: $base})
WHERE size($gone) > 0 AND g.daive_key IN $gone
WITH written, links, collect(g) AS gone
FOREACH (one IN [x IN links WHERE x.id IN $cut] | FOREACH (r IN [one.link] | DELETE r))
FOREACH (g IN gone | DELETE g)
FOREACH (row IN $things |
  FOREACH (_ IN CASE WHEN row.was IS NULL THEN [1] ELSE [] END |
    CREATE (:DaiveThing {daive_key: row.key}))
  MERGE (n:DaiveThing {daive_key: row.key})
  SET n += row.set
${[
  ...left.map((name) => whenIs("row.was", name, `REMOVE n:${quoted(name)}`)),
  ...types.map((name) => whenIs("row.type", name, `SET n:${quoted(name)}`)),
].join("\n")}
)
FOREACH (row IN $relations | FOREACH (one IN [x IN links WHERE x.id = row.id] |
  FOREACH (r IN [one.link] | SET r += row.set)))
FOREACH (row IN [x IN $relations WHERE NOT x.id IN [y IN links | y.id]] |
  MERGE (a:DaiveThing {daive_key: row.from})
  MERGE (b:DaiveThing {daive_key: row.to})
${named(relations.map((one) => one.name))
  .map((name) => whenIs("row.name", name, `CREATE (a)-[r:${quoted(name)}]->(b) SET r += row.set`))
  .join("\n")}
)
RETURN written`
    },
    row: Schema.Struct({ written: Schema.Number }),
  }),
  /**
   * Every thing and every relation of these names takes its new one, all at once: two may swap. A
   * relation is put beside one its things already have of that name: nothing is lost.
   */
  rename: statement<{
    readonly base: string
    readonly types: ReadonlyArray<Renamed>
    readonly relations: ReadonlyArray<Renamed>
  }>()({
    name: "rename",
    access: "WRITE",
    cypher: ({ types, relations }) =>
      [
        ...(types.length === 0
          ? []
          : [
              `OPTIONAL MATCH (n:DaiveThing {daive_base: $base})
WHERE any(one IN $types WHERE one.from IN labels(n))
WITH n, labels(n) AS had
FOREACH (n IN [x IN [n] WHERE x IS NOT NULL] |
${[
  ...types.map(({ from }) => whenHad("had", from, `REMOVE n:${quoted(from)}`)),
  ...types.map(({ from, to }) => whenHad("had", from, `SET n:${quoted(to)}`)),
].join("\n")}
)
WITH count(n) AS things`,
            ]),
        ...(relations.length === 0
          ? []
          : [
              `OPTIONAL MATCH (a:DaiveThing {daive_base: $base})-[r]->(b:DaiveThing {daive_base: $base})
WHERE any(one IN $relations WHERE one.from = type(r))
WITH [x IN collect({link: r, had: type(r), a: a, b: b, props: properties(r)})
  WHERE x.link IS NOT NULL] AS links
FOREACH (row IN links | FOREACH (r IN [row.link] | DELETE r))
FOREACH (row IN links | FOREACH (a IN [row.a] | FOREACH (b IN [row.b] |
${relations
  .map(({ from, to }) =>
    whenIs("row.had", from, `CREATE (a)-[s:${quoted(to)}]->(b) SET s = row.props`),
  )
  .join("\n")}
)))`,
            ]),
        "RETURN 1 AS done",
      ].join("\n"),
    row: Schema.Struct({ done: Schema.Number }),
  }),
}
