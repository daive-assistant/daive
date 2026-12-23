import { type GraphQLClient, makeGraphQLClient, type SecretHandle } from "@daive/sdk/server"
import { Effect } from "effect"
import type { Headers, HttpClient } from "effect/http"
import { codeOfErrors, reasonOfErrors } from "../domain/errors.ts"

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

/**
 * The client of Linear's GraphQL API. `heard` is told Linear's limits after every answer: what
 * the plugin slows down by.
 */
export const makeGraphQL = (
  heard: (limits: RateLimits) => Effect.Effect<void>,
): Effect.Effect<GraphQLClient<LinearConnection>, never, HttpClient.HttpClient> =>
  makeGraphQLClient<LinearConnection>({
    url: (connection) => connection.url,
    auth: { header: "authorization", value: (connection) => connection.key },
    errorOf: (errors) => ({ reason: reasonOfErrors(errors), code: codeOfErrors(errors) }),
    span: "linear.GraphQL.run",
    heard: (headers) => {
      const limits = limitsOf(headers)
      return Effect.andThen(
        limits.complexity === null
          ? Effect.void
          : Effect.annotateCurrentSpan("complexity", limits.complexity),
        heard(limits),
      )
    },
  })
