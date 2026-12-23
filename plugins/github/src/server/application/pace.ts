import { RemoteError } from "@daive/sdk/server"
import { Clock, Effect, Stream, SubscriptionRef } from "effect"
import type { Headers } from "effect/http"
import type { HourlyLimit } from "../../shared/model.ts"
import {
  type Asker,
  type Budget,
  budgetOf,
  holdOf,
  hourlyLimitOf,
  waitOf,
} from "../domain/limits.ts"

/**
 * What GitHub says of the token with each answer (what is left of the hour, its scopes), and the
 * reads held back by it. A write is never held: GitHub itself refuses it when nothing is left.
 */
export interface Pace {
  /** Told the headers of every answer. */
  readonly heard: (headers: Headers.Headers) => Effect.Effect<void>
  /** Runs a read asked by `asker` if it may leave now, else fails as limited, with how long. */
  readonly read: <A, R>(
    asker: Asker,
    read: Effect.Effect<A, RemoteError, R>,
  ) => Effect.Effect<A, RemoteError, R>
  /** The hourly limit once it is almost used, at once and on every change. */
  readonly limit: Stream.Stream<HourlyLimit | null>
  /** What the last answers said of the token. */
  readonly token: Effect.Effect<TokenFacts>
  /** Another account, or another server: what was heard no longer counts. */
  readonly forget: Effect.Effect<void>
}

export interface TokenFacts {
  /** The scopes of a classic token; `null` when GitHub does not say (a fine-grained one). */
  readonly scopes: ReadonlyArray<string> | null
  /** When it expires, as GitHub writes it. */
  readonly expiresAt: string | null
  /** The version of a GitHub Enterprise Server. */
  readonly version: string | null
}

const NOTHING: TokenFacts = { scopes: null, expiresAt: null, version: null }

const limited = (retryAfterMs: number) =>
  new RemoteError({ reason: "limited", status: null, code: null, retryAfterMs })

export const makePace: Effect.Effect<Pace> = Effect.gen(function* () {
  const budget = yield* SubscriptionRef.make<Budget | null>(null)
  let token = NOTHING
  /** Limits met one after the other without a time to wait for, and until when they hold. */
  let times = 0
  let heldUntil = 0

  const heard: Pace["heard"] = (headers) =>
    Effect.gen(function* () {
      const scopes = headers["x-oauth-scopes"]
      token = {
        scopes:
          scopes === undefined
            ? null
            : scopes
                .split(",")
                .map((one) => one.trim())
                .filter((one) => one !== ""),
        expiresAt: headers["github-authentication-token-expiration"] ?? null,
        version: headers["x-github-enterprise-version"] ?? null,
      }
      const said = budgetOf(headers)
      if (said !== null) yield* SubscriptionRef.set(budget, said)
    })

  const read: Pace["read"] = (asker, effect) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const until = Math.max(waitOf(yield* SubscriptionRef.get(budget), asker, now) ?? 0, heldUntil)
      if (until > now) return yield* limited(until - now)
      return yield* effect.pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            times = 0
          }),
        ),
        Effect.catchIf(
          (error) => error.reason === "limited" && error.retryAfterMs === undefined,
          () =>
            Effect.suspend(() => {
              const wait = holdOf(times)
              times += 1
              heldUntil = now + wait
              return Effect.fail(limited(wait))
            }),
        ),
      )
    })

  return {
    heard,
    read,
    limit: SubscriptionRef.changes(budget).pipe(
      Stream.mapEffect((said) =>
        Effect.map(Clock.currentTimeMillis, (now) => hourlyLimitOf(said, now)),
      ),
      Stream.changesWith((a, b) => a?.resetAt === b?.resetAt && a?.spent === b?.spent),
    ),
    token: Effect.sync(() => token),
    forget: Effect.suspend(() => {
      token = NOTHING
      times = 0
      heldUntil = 0
      return SubscriptionRef.set(budget, null)
    }),
  }
})
