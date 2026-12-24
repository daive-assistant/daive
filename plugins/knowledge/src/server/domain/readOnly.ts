import type { Value } from "@daive/sdk/contracts"
import { LIMITS } from "../../shared/index.ts"
import type { Rows } from "../ports.ts"
import type { Answer, PlanNode } from "./answer.ts"

/**
 * What stands between a query of Claude's and the person's Neo4j. The access mode `READ` refuses
 * every write, but not what reads the files or the network of the server, stops a transaction or
 * says how the server is set: the plan of the query tells, whatever the text looks like. What an
 * expression holds has no operator of its own: it is read in the details of the one that computes it.
 */

/** The operators no query of Claude's may have: `LOAD CSV`, procedures, administration, writes. */
const REFUSED =
  /^(LoadCSV|Terminate|Show|ProcedureCall|Create|Merge|Delete|DetachDelete|Set|Remove|Foreach|TransactionForeach|TransactionApply|DropConstraint|DropIndex|DoNothing)|Command$/

/** A query inside an expression: what it does is in no operator, so none is let through. */
const NESTED = /\b(COLLECT|COUNT|EXISTS)\s*\{/i

/** The functions of Neo4j itself that have a namespace: any other (APOC's, `genai`) may do anything. */
const OWN =
  /^(date|datetime|localdatetime|localtime|time|duration|point)\.\w+$|^vector\.similarity\.\w+$/i
const NAMESPACED = /((?:[\p{L}\p{N}_`]+\s*\.\s*)+[\p{L}\p{N}_`]+)\s*\(/gu

const nodesOf = (plan: PlanNode): ReadonlyArray<PlanNode> => [
  plan,
  ...(plan.children ?? []).flatMap(nodesOf),
]

const refusalOfDetails = (details: string): string | null => {
  if (NESTED.test(details)) {
    return "This query is refused for a subquery inside an expression: Neo4j does not say what it would do. Match it on its own (MATCH, OPTIONAL MATCH or CALL { … }), and name each result with AS."
  }
  const called = [...details.matchAll(NAMESPACED)].map(([, name = ""]) => name.replace(/\s/g, ""))
  const foreign = called.find((name) => !OWN.test(name))
  return foreign === undefined
    ? null
    : `This query is refused for ${foreign}: only the functions of Neo4j itself are run. Name each result with AS.`
}

/** What of a plan forbids the query, in English for Claude; `null` when it only reads the graph. */
export const refusalOfPlan = ({ queryPlan, queryType }: Answer): string | null => {
  if (queryPlan === undefined) return "Neo4j did not say what this query would do."
  if (queryType !== undefined && queryType !== "r") {
    return "Only queries that read are run: MATCH … RETURN …, without CREATE, MERGE, SET, DELETE."
  }
  const nodes = nodesOf(queryPlan)
  const details = nodes.flatMap((node) => node.arguments?.Details ?? [])
  if (details.length === 0) return "Neo4j did not say what this query would do."
  // `LoadCSV@neo4j`: the operator, and the database it runs on.
  const found = nodes
    .map(({ operatorType }) => operatorType.split("@")[0] ?? "")
    .find((operator) => REFUSED.test(operator))
  return found === undefined
    ? (details.map(refusalOfDetails).find((refusal) => refusal !== null) ?? null)
    : `This query is refused for its ${found}: only what reads the graph is run, never a write, LOAD CSV, a procedure, SHOW nor an administration command.`
}

/** The most characters an answer gives Claude, the texts of the base cut to fit with it. */
const MOST_CHARS = 60_000
/** A list of more numbers than this is an embedding, whatever it is called. */
const MOST_NUMBERS = 128

const lean = (value: Value): Value => {
  if (value === null || typeof value !== "object") return value
  if (Array.isArray(value)) {
    return value.length > MOST_NUMBERS && value.every((one) => typeof one === "number")
      ? null
      : value.map(lean)
  }
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name]) => name !== "daive_embedding" && name !== "daive_words")
      .map(([name, one]) => [name, lean(one as Value)]),
  )
}

/** The rows of an answer as Claude reads them: without the embeddings, and bounded. */
export const rowsOf = ({ data }: Answer): Rows => {
  const { fields, values } = data ?? { fields: [], values: [] }
  const rows: Array<ReadonlyArray<Value>> = []
  let chars = 0
  for (const value of values.slice(0, LIMITS.rows)) {
    const row = value.map(lean)
    chars += JSON.stringify(row).length
    if (chars > MOST_CHARS && rows.length > 0) break
    rows.push(row)
  }
  return { columns: fields, rows, cut: rows.length < values.length }
}
