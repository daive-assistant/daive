import type { Value } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { CODES, FakeGraph, play } from "./graph.ts"
import { embeddingOf } from "./meaning.ts"

/**
 * A fake Neo4j, as its Query API answers, and a fake Ollama. It knows the plugin's statements by
 * their names (`graph.ts`) and a few free queries by their text; it reads no Cypher.
 */

export const USER = "neo4j"
export const PASSWORD = "a-made-up-password"
export const DATABASE = "neo4j"
export const MODEL = "embeddinggemma"

export const FakeNeo4j = Schema.Struct({
  /** It answers nothing, as when its container is stopped. */
  down: Schema.Boolean,
  graph: FakeGraph,
})
export type FakeNeo4j = typeof FakeNeo4j.Type

interface FreeQuery {
  readonly cypher: string
  readonly fields: ReadonlyArray<string>
  readonly rows: (graph: FakeGraph, base: string) => ReadonlyArray<ReadonlyArray<Value>>
}

const compare = (a: Value | undefined, b: Value | undefined): number => {
  const [one, other] = [String(a), String(b)]
  return one < other ? -1 : one > other ? 1 : 0
}
const ofType = ({ nodes }: FakeGraph, base: string, type: string) =>
  nodes.filter(({ labels, props }) => props.daive_base === base && labels.includes(type))

/** The free queries it knows, white space aside. */
export const QUERIES = {
  decisions: {
    cypher: `MATCH (d:Decision {daive_base: $base})
RETURN d.title AS title, d.status AS status ORDER BY title`,
    fields: ["title", "status"],
    rows: (graph, base) =>
      ofType(graph, base, "Decision")
        .map(({ props }) => [props.title ?? null, props.status ?? null])
        .toSorted(([a], [b]) => compare(a, b)),
  },
  pitfallsByService: {
    cypher: `MATCH (p:Pitfall {daive_base: $base})-[:AFFECTS]->(s:Service)
RETURN s.title AS service, count(p) AS pitfalls ORDER BY pitfalls DESC, service`,
    fields: ["service", "pitfalls"],
    rows: (graph, base) => {
      const pitfalls = new Set(ofType(graph, base, "Pitfall").map(({ props }) => props.daive_key))
      return ofType(graph, base, "Service")
        .map(({ props }): readonly [Value, number] => [
          props.title ?? null,
          graph.edges.filter(
            ({ name, from, to }) =>
              name === "AFFECTS" && pitfalls.has(from) && to === props.daive_key,
          ).length,
        ])
        .filter(([, count]) => count > 0)
        .toSorted(([a, x], [b, y]) => y - x || compare(a, b))
    },
  },
} as const satisfies Readonly<Record<string, FreeQuery>>

const lean = (cypher: string): string => cypher.replace(/\s+/g, " ").trim()

/** What the plan of a query of Claude's would say of it, by its words: enough to see it refused. */
const OPERATORS: ReadonlyArray<readonly [RegExp, string, string]> = [
  [/\bLOAD\s+CSV\b/i, "LoadCSV", "r"],
  [/\bDELETE\b/i, "Delete", "rw"],
  [/\bMERGE\b/i, "Merge", "rw"],
  [/\bCREATE\b/i, "Create", "rw"],
  [/\bSET\b/i, "SetProperty", "rw"],
  [/\bREMOVE\b/i, "RemoveLabels", "rw"],
  [/^\s*SHOW\b/i, "AdministrationCommand", "s"],
  [/\bCALL\b/i, "ProcedureCall", "r"],
]

interface Request {
  /** As it is sent: `Basic …`. */
  readonly authorization: string | null
  readonly database: string
  readonly body: unknown
}

interface Answered {
  readonly status: number
  /** `null`: no body of the Query API, as a proxy whose Neo4j is stopped. */
  readonly body: unknown
  readonly world: FakeNeo4j
  /** The statement that changed the graph as someone asked, for the Devtools. */
  readonly wrote: { readonly statement: string; readonly parameters: unknown } | null
}

const Sent = Schema.Struct({
  statement: Schema.String,
  parameters: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  accessMode: Schema.optionalKey(Schema.String),
})
const isSent = Schema.is(Sent)

const plan = (operator: string) => ({
  operatorType: "ProduceResults@neo4j",
  arguments: { Details: "rows" },
  children: [{ operatorType: `${operator}@neo4j`, children: [] }],
})

const account = `Basic ${btoa(`${USER}:${PASSWORD}`)}`

/** What the fake Neo4j answers to a statement, and the world it leaves. */
export const answer = (world: FakeNeo4j, request: Request): Answered => {
  const say = (status: number, body: unknown): Answered => ({ status, body, world, wrote: null })
  const fail = (status: number, code: string, message: string) =>
    say(status, { errors: [{ code, message }] })
  if (world.down) return say(503, null)
  if (request.authorization !== account) {
    return fail(401, "Neo.ClientError.Security.Unauthorized", "Invalid credential.")
  }
  if (request.database !== DATABASE) {
    return fail(404, "Neo.ClientError.Database.DatabaseNotFound", "Graph not found")
  }
  const { body } = request
  if (!isSent(body)) return fail(400, "Neo.ClientError.Request.Invalid", "Not a query")
  const { statement, parameters = {} } = body
  const access = body.accessMode === "READ" ? "READ" : "WRITE"

  const name = /^\/\* daive:([a-z-]+) \*\/\n/.exec(statement)?.[1]
  const played = name === undefined ? null : play(world.graph, name, parameters, access)
  if (name !== undefined && played !== null) {
    if ("code" in played) {
      // What Neo4j sees before it runs it is a 400; what fails while it runs, an error in a 202.
      return fail(played.code === CODES.accessMode ? 400 : 202, played.code, "Refused")
    }
    const fields = [...new Set(played.rows.flatMap((row) => Object.keys(row)))]
    return {
      status: 202,
      body: {
        data: { fields, values: played.rows.map((row) => fields.map((field) => row[field])) },
        queryType: access === "READ" ? "r" : "rw",
      },
      world: { ...world, graph: played.graph },
      wrote: name === "write" || name === "rename" ? { statement: name, parameters } : null,
    }
  }

  const explained = /^EXPLAIN\s+/i.exec(statement)
  const cypher = statement.slice(explained?.[0].length ?? 0)
  const operation = OPERATORS.find(([words]) => words.test(cypher))
  const known: FreeQuery | undefined = Object.values(QUERIES).find(
    (one) => lean(one.cypher) === lean(cypher),
  )
  if (known === undefined && operation === undefined) {
    const texts = Object.values(QUERIES).map((one) => lean(one.cypher))
    return fail(
      400,
      "Neo.ClientError.Statement.SyntaxError",
      `This is the sandbox's fake Neo4j: it only knows ${texts.join(" and ")}`,
    )
  }
  const [, operator, queryType] = operation ?? [null, "NodeByLabelScan", "r"]
  if (explained !== null) {
    return say(202, {
      data: { fields: known?.fields ?? [], values: [] },
      queryPlan: plan(operator),
      queryType,
    })
  }
  if (known === undefined) {
    return queryType === "rw" && access === "READ"
      ? fail(400, CODES.accessMode, "Writing in read access mode not allowed.")
      : fail(400, "Neo.ClientError.Statement.NotSupported", "The sandbox's fake runs no such query")
  }
  const values = known.rows(world.graph, String(parameters.base))
  return say(202, { data: { fields: known.fields, values }, queryType })
}

/** What the fake Ollama answers to `POST /api/embed`. */
export const embed = (body: unknown): { readonly status: number; readonly body: unknown } => {
  const { model, input } = (body ?? {}) as { readonly model?: unknown; readonly input?: unknown }
  if (model !== MODEL) return { status: 404, body: { error: "model not found" } }
  return {
    status: 200,
    body: { model, embeddings: (Array.isArray(input) ? input : []).map(String).map(embeddingOf) },
  }
}
