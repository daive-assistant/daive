import { Effect, Ref } from "effect"
import { errorOf, type Neo4j, type Neo4jConnection, QUERY_SECONDS } from "../../adapters/neo4j.ts"
import type { Answer } from "../../domain/answer.ts"
import { refusalOfPlan, rowsOf } from "../../domain/readOnly.ts"
import { STATEMENTS } from "../../domain/statements.ts"
import type { Base, OntologyFile } from "../../ports.ts"
import type { English } from "../agent/english.ts"
import type { Access } from "./access.ts"

const refuse = (reason: string) => Effect.fail({ reason })

const LONGEST_WHY = 600

/**
 * Claude's own Cypher. Neo4j must refuse a write sent as a read (it is tried once per database),
 * must say the plan of the query and the plan must only read the graph; then the query runs as a
 * read. The text is never looked at: Cypher can write a word in many ways. Neo4j is told to stop
 * after ten seconds, which it does between two rows: a loop inside one expression escapes it.
 */
export const makeQuery = (parts: {
  readonly access: Access
  readonly neo4j: Neo4j
  readonly file: OntologyFile
  readonly english: English
}): Effect.Effect<Base["query"]> =>
  Effect.gen(function* () {
    const { access, neo4j, file, english } = parts
    /** The databases that were seen to refuse a write sent as a read. */
    const proved = yield* Ref.make<ReadonlySet<string>>(new Set())

    const prove = (at: Neo4jConnection) =>
      Effect.gen(function* () {
        const place = `${at.url}/${at.database}`
        if ((yield* Ref.get(proved)).has(place)) return
        const refused = yield* neo4j.run(at, STATEMENTS.probe, {}).pipe(
          Effect.as(false),
          Effect.catch((error) =>
            error.code === null
              ? refuse(english.say(access.refusedOf(error).message))
              : Effect.succeed(error.code === "Neo.ClientError.Statement.AccessMode"),
          ),
        )
        if (!refused) {
          return yield* refuse(
            "This Neo4j does not refuse a write sent as a read: Daive runs no query of yours on it. Use the other tools of the knowledge base.",
          )
        }
        yield* Ref.update(proved, (places) => new Set([...places, place]))
      })

    /** Neo4j's own words are given for the plan alone, which reads nothing of what the base holds. */
    const whyOf = (answer: Answer, planned: boolean): string | null => {
      const error = errorOf(answer, 200)
      if (error === null) return null
      if (error.code?.includes("TimedOut") === true) {
        return `The query took more than ${QUERY_SECONDS} seconds: ask for less.`
      }
      const words = planned ? answer.errors?.[0]?.message : undefined
      return `Neo4j refused the query (${error.code})${words === undefined ? "." : `: ${words.slice(0, LONGEST_WHY)}`}`
    }

    return Effect.fn("knowledge.Base.query")(function* (cypher: string) {
      const saying = <A>(effect: Effect.Effect<A, Parameters<typeof english.say>[0]>) =>
        Effect.mapError(effect, (message) => ({ reason: english.say(message) }))
      const { base } = yield* saying(Effect.mapError(file.usable, ({ message }) => message))
      const at = yield* saying(Effect.mapError(access.connected, ({ message }) => message))
      yield* prove(at)
      const asked = (explain: boolean) =>
        Effect.gen(function* () {
          const answer = yield* saying(
            Effect.mapError(
              neo4j.ask(at, cypher, { base }, explain),
              (error) => access.refusedOf(error).message,
            ),
          )
          const why = whyOf(answer, explain)
          return why === null ? answer : yield* refuse(why)
        })
      const refusal = refusalOfPlan(yield* asked(true))
      if (refusal !== null) return yield* refuse(refusal)
      return rowsOf(yield* asked(false))
    })
  })
