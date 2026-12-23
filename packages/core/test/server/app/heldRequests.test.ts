import { failOnStatus, sendRemote } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber, Ref } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { TestClock } from "effect/testing"
import { heldRequests } from "../../../src/server/app/heldRequests.ts"

const SERVICE = "https://forge.example.com/api/v4"

const asking = (url: string, token = "one") =>
  HttpClientRequest.get(url).pipe(HttpClientRequest.bearerToken(token))

/**
 * A service that counts what reaches it and answers `status` with `retryAfter` (no header when
 * `null`), as long as `limiting` is on, else 200.
 */
const service = (retryAfter: string | null, status = 429) =>
  Effect.gen(function* () {
    const reached = yield* Ref.make<ReadonlyArray<string>>([])
    const limiting = yield* Ref.make(true)
    const client = HttpClient.make((request) =>
      Effect.gen(function* () {
        yield* Ref.update(reached, (all) => [...all, request.url])
        const limited = yield* Ref.get(limiting)
        return HttpClientResponse.fromWeb(
          request,
          limited
            ? new Response(null, {
                status,
                headers: retryAfter === null ? {} : { "retry-after": retryAfter },
              })
            : new Response("{}", { status: 200 }),
        )
      }),
    )
    return { client: heldRequests(client), reached: Ref.get(reached), limiting }
  })

const statusOf = (client: HttpClient.HttpClient, url: string, token?: string) =>
  Effect.map(client.execute(asking(url, token)), (response) => ({
    status: response.status,
    retryAfter: response.headers["retry-after"],
  }))

describe("heldRequests", () => {
  it.effect("lets nothing leave while the service asked to wait, and says what is left", () =>
    Effect.gen(function* () {
      const { client, reached } = yield* service("120")
      assert.deepStrictEqual(yield* statusOf(client, `${SERVICE}/a`), {
        status: 429,
        retryAfter: "120",
      })
      yield* TestClock.adjust(30_500)
      const held = [
        yield* statusOf(client, `${SERVICE}/b`),
        yield* statusOf(client, `${SERVICE}/c`),
        yield* statusOf(client, `${SERVICE}/d`),
      ]
      // Rounded up, in seconds.
      assert.deepStrictEqual(held, Array(3).fill({ status: 429, retryAfter: "90" }))
      assert.deepStrictEqual(yield* reached, [`${SERVICE}/a`])
    }),
  )

  it.effect("fails as a real 429 does for what reads the answer", () =>
    Effect.gen(function* () {
      const { client } = yield* service("120")
      yield* statusOf(client, `${SERVICE}/a`)
      const read = (url: string) =>
        sendRemote(client, asking(url)).pipe(Effect.flatMap(failOnStatus), Effect.flip)
      const held = yield* read(`${SERVICE}/b`)
      assert.strictEqual(held.reason, "limited")
      assert.strictEqual(held.retryAfterMs, 120_000)
      yield* TestClock.adjust(30_500)
      const later = yield* read(`${SERVICE}/c`)
      assert.strictEqual(later.reason, "limited")
      // What is left, rounded up to the second.
      assert.strictEqual(later.retryAfterMs, 90_000)
    }),
  )

  it.effect("holds after a 529 as after a 429, and only when it says for how long", () =>
    Effect.gen(function* () {
      const { client, reached } = yield* service("120", 529)
      // The service's own answer comes back as it is; those made here are 429s.
      assert.deepStrictEqual(yield* statusOf(client, `${SERVICE}/a`), {
        status: 529,
        retryAfter: "120",
      })
      assert.deepStrictEqual(yield* statusOf(client, `${SERVICE}/b`), {
        status: 429,
        retryAfter: "120",
      })
      assert.deepStrictEqual(yield* reached, [`${SERVICE}/a`])

      const bare = yield* service(null, 529)
      yield* statusOf(bare.client, `${SERVICE}/a`)
      yield* statusOf(bare.client, `${SERVICE}/b`)
      assert.strictEqual((yield* bare.reached).length, 2)
    }),
  )

  it.effect("goes again when the wait has passed", () =>
    Effect.gen(function* () {
      const { client, reached, limiting } = yield* service("120")
      yield* statusOf(client, `${SERVICE}/a`)
      yield* TestClock.adjust(120_000)
      yield* Ref.set(limiting, false)
      assert.strictEqual((yield* statusOf(client, `${SERVICE}/b`)).status, 200)
      assert.deepStrictEqual(yield* reached, [`${SERVICE}/a`, `${SERVICE}/b`])
    }),
  )

  it.effect("holds another origin or another token apart", () =>
    Effect.gen(function* () {
      const { client, reached } = yield* service("120")
      yield* statusOf(client, `${SERVICE}/a`)
      yield* statusOf(client, "https://other.example.com/api/v4/a")
      yield* statusOf(client, `${SERVICE}/a`, "two")
      assert.strictEqual((yield* reached).length, 3)
      // Each of those is limited in its turn, and held.
      yield* statusOf(client, "https://other.example.com/api/v4/b")
      yield* statusOf(client, `${SERVICE}/b`, "two")
      assert.strictEqual((yield* reached).length, 3)
    }),
  )

  it.effect("holds another plugin's door apart", () =>
    Effect.gen(function* () {
      const mine = yield* service("120")
      const yours = yield* service("120")
      yield* statusOf(mine.client, `${SERVICE}/a`)
      yield* statusOf(yours.client, `${SERVICE}/a`)
      assert.strictEqual((yield* yours.reached).length, 1)
    }),
  )

  it.effect("holds nothing for a 429 that does not say for how long, or says it badly", () =>
    Effect.gen(function* () {
      for (const retryAfter of [null, "soon", "0"]) {
        const { client, reached } = yield* service(retryAfter)
        yield* statusOf(client, `${SERVICE}/a`)
        yield* statusOf(client, `${SERVICE}/b`)
        assert.strictEqual((yield* reached).length, 2, String(retryAfter))
      }
    }),
  )

  it.effect("holds no more than an hour", () =>
    Effect.gen(function* () {
      const { client, reached } = yield* service("86400")
      yield* statusOf(client, `${SERVICE}/a`)
      yield* TestClock.adjust(3_600_000)
      yield* statusOf(client, `${SERVICE}/b`)
      assert.strictEqual((yield* reached).length, 2)
    }),
  )

  it.effect("keeps the latest of the times of two requests in flight", () =>
    Effect.gen(function* () {
      const client = heldRequests(
        HttpClient.make((request) =>
          Effect.gen(function* () {
            const slow = request.url.endsWith("/slow")
            // The one that asks for less answers last: it must not shorten the wait.
            if (!slow) yield* Effect.sleep(10_000)
            return HttpClientResponse.fromWeb(
              request,
              new Response(null, {
                status: 429,
                headers: { "retry-after": slow ? "300" : "100" },
              }),
            )
          }),
        ),
      )
      const first = yield* Effect.forkChild(statusOf(client, `${SERVICE}/fast`))
      const second = yield* Effect.forkChild(statusOf(client, `${SERVICE}/slow`))
      yield* TestClock.adjust(10_000)
      yield* Effect.all([Fiber.join(first), Fiber.join(second)])
      const answer = yield* statusOf(client, `${SERVICE}/after`)
      assert.deepStrictEqual(answer, { status: 429, retryAfter: "290" })
    }),
  )

  it.effect("passes through a request whose address is not one", () =>
    Effect.gen(function* () {
      const { client, reached } = yield* service(null)
      const failed = yield* Effect.flip(client.execute(HttpClientRequest.get("not an address")))
      assert.isDefined(failed)
      assert.strictEqual((yield* reached).length, 0)
    }),
  )
})
