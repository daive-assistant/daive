import {
  failOnStatus,
  RemoteError,
  remoteErrorOfStatus,
  retryRemote,
  type SecretHandle,
  sendRemote,
} from "@daive/sdk/server"
import { Effect, Schema } from "effect"
import { type Headers, HttpClient, HttpClientRequest } from "effect/http"
import { codeOfErrors, GraphQLErrors, reasonOfErrors } from "../domain/errors.ts"
import type { LinearRequest } from "../domain/queries.ts"

/**
 * The one file that talks to Linear: GraphQL over the core's requests to an outside service
 * (`Remote.ts`), on the plugin's `HttpClient`, so that a 429 that says how long to wait is the
 * common gate's. A query is tried again after a network failure, a mutation is sent once.
 *
 * The key goes in `Authorization` as it is (no `Bearer`), by its name: the vault puts it in place as
 * the request leaves. Linear answers 200 with `errors`: they are read by `extensions.code`, never by
 * the message. An error names a reason, a status and a code, never the request, its headers or
 * what Linear answered. The trace `linear.GraphQL.run` keeps the operation, the error code and
 * the points Linear counted (`X-Complexity`).
 */

/** Where Linear answers, and with what key. */
export interface LinearConnection {
  readonly url: string
  readonly key: SecretHandle
}

/** What Linear says of its limits after a request; `null` where it said nothing. */
export interface RateLimits {
  readonly requestsRemaining: number | null
  readonly requestsLimit: number | null
  /** When the requests' window starts again, epoch ms. */
  readonly requestsReset: number | null
  readonly complexityRemaining: number | null
  readonly complexityLimit: number | null
  readonly complexityReset: number | null
  /** The points this request cost. */
  readonly complexity: number | null
}

/** The GraphQL client of a service: the contract of spec 25, written here with Linear. */
export interface GraphQLClient<C> {
  /** A read: tried again after a transient failure. */
  readonly query: <A, I>(
    connection: C,
    request: LinearRequest,
    schema: Schema.Codec<A, I>,
  ) => Effect.Effect<A, RemoteError>
  /** A write: sent once, never tried again. */
  readonly mutate: <A, I>(
    connection: C,
    request: LinearRequest,
    schema: Schema.Codec<A, I>,
  ) => Effect.Effect<A, RemoteError>
}

const numberOf = (headers: Headers.Headers, name: string): number | null => {
  const value = headers[name]
  if (value === undefined || value.trim() === "") return null
  const read = Number(value)
  return Number.isFinite(read) ? read : null
}

/** Linear's limits, as its headers say them. */
export const limitsOf = (headers: Headers.Headers): RateLimits => ({
  requestsRemaining: numberOf(headers, "x-ratelimit-requests-remaining"),
  requestsLimit: numberOf(headers, "x-ratelimit-requests-limit"),
  requestsReset: numberOf(headers, "x-ratelimit-requests-reset"),
  complexityRemaining: numberOf(headers, "x-ratelimit-complexity-remaining"),
  complexityLimit: numberOf(headers, "x-ratelimit-complexity-limit"),
  complexityReset: numberOf(headers, "x-ratelimit-complexity-reset"),
  complexity: numberOf(headers, "x-complexity"),
})

const Answer = Schema.Struct({
  data: Schema.optionalKey(Schema.Unknown),
  errors: Schema.optionalKey(GraphQLErrors),
})
const decodeAnswer = Schema.decodeUnknownOption(Answer)

/**
 * The client of Linear's GraphQL API. `heard` is told Linear's limits after every answer: what
 * the plugin slows down by.
 */
export const makeGraphQL = (
  heard: (limits: RateLimits) => Effect.Effect<void>,
): Effect.Effect<GraphQLClient<LinearConnection>, never, HttpClient.HttpClient> =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient

    const once = <A, I>(
      connection: LinearConnection,
      request: LinearRequest,
      schema: Schema.Codec<A, I>,
    ): Effect.Effect<A, RemoteError> =>
      Effect.gen(function* () {
        const sent = HttpClientRequest.make("POST")(connection.url, { acceptJson: true }).pipe(
          HttpClientRequest.setHeader("authorization", connection.key.placeholder),
          HttpClientRequest.bodyJsonUnsafe({
            query: request.query,
            variables: request.variables ?? {},
            operationName: request.operation,
          }),
        )
        const response = yield* sendRemote(client, sent)
        const limits = limitsOf(response.headers)
        if (limits.complexity !== null) {
          yield* Effect.annotateCurrentSpan("complexity", limits.complexity)
        }
        yield* heard(limits)
        // A 429 that says how long to wait is the common gate's: its error carries it.
        if (response.status === 429) yield* failOnStatus(response)
        const body = yield* response.json.pipe(Effect.option)
        const answer = body._tag === "Some" ? decodeAnswer(body.value) : body
        const errors = answer._tag === "Some" ? (answer.value.errors ?? []) : []
        if (errors.length > 0) {
          return yield* new RemoteError({
            reason: reasonOfErrors(errors),
            status: response.status,
            code: codeOfErrors(errors),
          })
        }
        if (response.status >= 400) return yield* remoteErrorOfStatus(response.status)
        if (answer._tag === "None")
          return yield* new RemoteError({
            reason: "unexpected",
            status: response.status,
            code: null,
          })
        return yield* Schema.decodeUnknownEffect(schema)(answer.value.data).pipe(
          // Which read it was, for the log: never what Linear answered.
          Effect.tapError(() =>
            Effect.logWarning("An answer of Linear does not read").pipe(
              Effect.annotateLogs({ operation: request.operation }),
            ),
          ),
          Effect.mapError(
            () => new RemoteError({ reason: "unexpected", status: response.status, code: null }),
          ),
        )
      })

    const run = <A, I>(
      connection: LinearConnection,
      request: LinearRequest,
      schema: Schema.Codec<A, I>,
      tried: "again" | "once",
    ) =>
      (tried === "again"
        ? retryRemote(once(connection, request, schema))
        : once(connection, request, schema)
      ).pipe(
        Effect.tapError((error) => Effect.annotateCurrentSpan("code", error.code ?? error.reason)),
        Effect.withSpan("linear.GraphQL.run", { attributes: { operation: request.operation } }),
      )

    return {
      query: (connection, request, schema) => run(connection, request, schema, "again"),
      mutate: (connection, request, schema) => run(connection, request, schema, "once"),
    }
  })
