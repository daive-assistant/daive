import type { Value } from "@daive/sdk/contracts"
import {
  isTransient,
  REMOTE_TIMEOUT,
  RemoteError,
  remoteErrorOfStatus,
  retryRemote,
  type SecretHandle,
  sendRemote,
} from "@daive/sdk/server"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Answer } from "../domain/answer.ts"
import type { Statement } from "../domain/statements.ts"

/**
 * The one file that speaks to Neo4j, over its Query API (HTTP and JSON). Not its driver, which
 * needs the password in this process: here it is a name, that the vault puts in place. Not
 * `makeRemoteClient` either: Neo4j says what went wrong in the body, by a code, whatever the
 * status, a 202 included.
 *
 * An error names a reason, a status and Neo4j's own code, never what was asked, a parameter nor
 * what the base holds; a trace, the statement's name and the code.
 */

/** Where the base is, and as whom. */
export interface Neo4jConnection {
  readonly url: string
  readonly database: string
  readonly user: string
  readonly password: SecretHandle
}

/** How long Neo4j works on a statement before it gives it up, less than a request waits. */
const SECONDS = 15
/** How long it works on a query of Claude's. */
export const QUERY_SECONDS = 10

export interface Neo4j {
  /** One named statement and its rows. A read is tried again after a failure, a write never. */
  readonly run: <P extends object, Row>(
    connection: Neo4jConnection,
    statement: Statement<P, Row>,
    params: P,
  ) => Effect.Effect<ReadonlyArray<Row>, RemoteError>
  /** Claude's own text, to read only: its whole answer, its errors in it. `explain`: its plan alone. */
  readonly ask: (
    connection: Neo4jConnection,
    cypher: string,
    params: Readonly<Record<string, Value>>,
    explain: boolean,
  ) => Effect.Effect<Answer, RemoteError>
}

const decodeAnswer = Schema.decodeUnknownEffect(Answer)

/** What a code of Neo4j's means to whoever asked. */
const reasonOf = (code: string): RemoteError["reason"] =>
  /\.Security\.(Unauthorized|AuthenticationRateLimit|CredentialsExpired|TokenExpired)$/.test(code)
    ? "refused"
    : code.includes(".Security.")
      ? "forbidden"
      : code.includes(".Database.")
        ? "missing"
        : "failed"

/** No user of a Basic account: a `:` would end it, and `{{` would name another secret. */
const NOT_A_USER = /^\s|:|\p{Cc}|\{\{|\}\}/u

const unexpected = (status: number) => new RemoteError({ reason: "unexpected", status, code: null })

/** What an answer says went wrong, or `null`. */
export const errorOf = (answer: Answer, status: number): RemoteError | null => {
  const first = answer.errors?.[0]
  return first === undefined
    ? null
    : new RemoteError({ reason: reasonOf(first.code), status, code: first.code })
}

/** The client of Neo4j's Query API, on the plugin's `HttpClient`. */
export const makeNeo4j: Effect.Effect<Neo4j, never, HttpClient.HttpClient> = Effect.gen(
  function* () {
    const client = yield* HttpClient.HttpClient

    /** Sends `statement` once. An answer whose body is not one of the Query API fails by its status. */
    const send = (
      { url, database, user, password }: Neo4jConnection,
      body: {
        readonly statement: string
        readonly parameters: object
        readonly accessMode?: "READ"
        readonly maxExecutionTime: number
      },
    ) =>
      Effect.gen(function* () {
        if (NOT_A_USER.test(user)) {
          return yield* new RemoteError({ reason: "failed", status: null, code: null })
        }
        const response = yield* sendRemote(
          client,
          HttpClientRequest.post(`${url}/db/${encodeURIComponent(database)}/query/v2`, {
            acceptJson: true,
          }).pipe(
            HttpClientRequest.setHeader("authorization", `Basic ${user}:${password.placeholder}`),
            HttpClientRequest.bodyJsonUnsafe(body),
          ),
        )
        const { status } = response
        const answer = yield* response.json.pipe(
          Effect.flatMap(decodeAnswer),
          Effect.mapError(() => (status >= 400 ? remoteErrorOfStatus(status) : unexpected(status))),
        )
        if (status >= 400 && (answer.errors ?? []).length === 0) {
          return yield* remoteErrorOfStatus(status)
        }
        return { answer, status }
      }).pipe(
        Effect.timeoutOrElse({
          duration: REMOTE_TIMEOUT,
          orElse: () =>
            Effect.fail(new RemoteError({ reason: "unreachable", status: null, code: null })),
        }),
      )

    const run: Neo4j["run"] = (connection, statement, params) => {
      const once = Effect.gen(function* () {
        const { answer, status } = yield* send(connection, {
          statement: statement.cypher(params),
          parameters: params,
          ...(statement.access === "READ" ? { accessMode: "READ" as const } : {}),
          maxExecutionTime: SECONDS,
        })
        const failed = errorOf(answer, status)
        if (failed !== null) return yield* failed
        const { fields, values } = answer.data ?? { fields: [], values: [] }
        return yield* Schema.decodeUnknownEffect(Schema.Array(statement.row))(
          values.map((value) => Object.fromEntries(fields.map((name, at) => [name, value[at]]))),
        ).pipe(Effect.mapError(() => unexpected(status)))
      })
      return (statement.access === "READ" ? retryRemote(once) : once).pipe(
        Effect.tapError((error) => Effect.annotateCurrentSpan("code", error.code ?? error.reason)),
        Effect.withSpan("knowledge.Neo4j.run", { attributes: { statement: statement.name } }),
      )
    }

    const ask: Neo4j["ask"] = (connection, cypher, params, explain) =>
      Effect.map(
        send(connection, {
          statement: explain ? `EXPLAIN ${cypher}` : cypher,
          parameters: params,
          accessMode: "READ",
          maxExecutionTime: QUERY_SECONDS,
        }),
        ({ answer }) => answer,
      ).pipe(Effect.withSpan("knowledge.Neo4j.ask", { attributes: { explain } }))

    return { run, ask }
  },
)

/** Whether a write that failed so may have been made all the same. */
export const mayHaveWritten = (error: RemoteError): boolean =>
  error.code === null && (isTransient(error) || error.reason === "unexpected")
