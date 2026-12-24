import { RemoteError } from "@daive/sdk/server"
import { Effect, Schema } from "effect"
import { type FakeGraph, merged, play } from "../../src/sandbox/graph.ts"
import type { Neo4j } from "../../src/server/adapters/neo4j.ts"
import type { Answer } from "../../src/server/domain/answer.ts"
import type { Props } from "../../src/server/domain/statements.ts"

/** The graph of the sandbox's fake, given in place, without HTTP: what the tests of the base run on. */
export const memoryNeo4j = () => {
  let graph: FakeGraph = { nodes: [], edges: [] }
  /** Every statement sent, by its name. */
  const sent: Array<string> = []
  /** What the next statement of a name does in place of answering. */
  const next = new Map<string, "lost" | "refused">()
  let asked: ReadonlyArray<Answer> = []

  const neo4j: Neo4j = {
    run: (_, statement, params) =>
      Effect.gen(function* () {
        sent.push(statement.name)
        // A name no ontology may hold is a defect here as it is there.
        statement.cypher(params)
        const outcome = next.get(statement.name)
        next.delete(statement.name)
        if (outcome === "refused") {
          return yield* new RemoteError({ reason: "refused", status: 401, code: "Neo.X" })
        }
        const played = play(graph, statement.name, params, statement.access)
        if (played === null) return yield* Effect.die(`no statement ${statement.name}`)
        if ("code" in played) {
          return yield* new RemoteError({ reason: "failed", status: 202, code: played.code })
        }
        graph = played.graph
        if (outcome === "lost") {
          return yield* new RemoteError({ reason: "unreachable", status: null, code: null })
        }
        return yield* Effect.orDie(
          Schema.decodeUnknownEffect(Schema.Array(statement.row))(played.rows),
        )
      }),
    ask: (_, cypher, __, explain) =>
      Effect.sync(() => {
        sent.push(explain ? `EXPLAIN ${cypher}` : cypher)
        const [answer = {}, ...rest] = asked
        asked = rest
        return answer
      }),
  }

  return {
    neo4j: Effect.succeed(neo4j),
    sent,
    next,
    /** What I change in the database without Daive. */
    hand: (key: string, props: Props) =>
      Effect.sync(() => {
        graph = {
          ...graph,
          nodes: graph.nodes.map((node) =>
            node.props.daive_key === key ? { ...node, props: merged(node.props, props) } : node,
          ),
        }
      }),
    /** The answers of the queries of Claude's to come. */
    answer: (...all: ReadonlyArray<Answer>) => {
      asked = all
    },
  }
}
