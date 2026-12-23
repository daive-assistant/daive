import { createHash } from "node:crypto"
import { isLimitStatus, retryAfterOf } from "@daive/sdk/server"
import { Clock, Effect } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"

/**
 * The door of a plugin's `HttpClient` that closes when a service asks to wait. After a limit (429
 * or 529, `isLimitStatus`) that says for how long (`Retry-After`, read by `retryAfterOf`: at most
 * an hour), it keeps in memory until when, as an absolute time. Every request that follows to the
 * same origin with the same `Authorization` (a secret named by its placeholder, with `stamp`, which
 * changes when the secret does) is answered at once by a 429 made here, whose `retry-after` is what
 * is left in seconds, rounded up: nothing leaves, and what reads the answer (`failOnStatus`) sees a
 * limit as it sees a real one. Another origin or another token is another budget: it goes. A limit
 * without the header holds nothing. Requests already on their way end as they do.
 *
 * The authorization is kept as a fingerprint alone. A restart forgets the wait: one request leaves,
 * is limited again, and closes the door again. Made once per plugin, so that a plugin that is
 * limited does not hold another.
 */
export const heldRequests = (
  client: HttpClient.HttpClient,
  stamp: Effect.Effect<string> = Effect.succeed(""),
): HttpClient.HttpClient => {
  /** Until when (epoch milliseconds) each origin and token waits. */
  const held = new Map<string, number>()

  const keyOf = (url: string, authorization: string): string | null => {
    try {
      const fingerprint = createHash("sha256").update(authorization).digest("hex")
      return `${new URL(url).origin}\u0000${fingerprint}`
    } catch {
      return null
    }
  }

  return HttpClient.transform(client, (response, request) => {
    return Effect.gen(function* () {
      const named = `${request.headers.authorization ?? ""}\u0000${yield* stamp}`
      const key = keyOf(request.url, named)
      if (key === null) return yield* response
      const now = yield* Clock.currentTimeMillis
      const until = held.get(key)
      if (until !== undefined) {
        if (until > now) {
          return HttpClientResponse.fromWeb(
            request,
            new Response(null, {
              status: 429,
              headers: { "retry-after": String(Math.ceil((until - now) / 1000)) },
            }),
          )
        }
        held.delete(key)
      }
      const answered = yield* response
      if (isLimitStatus(answered.status)) {
        const at = yield* Clock.currentTimeMillis
        const asked = retryAfterOf(answered.headers, at)
        if (asked !== null) held.set(key, Math.max(held.get(key) ?? 0, at + asked))
      }
      return answered
    })
  })
}
