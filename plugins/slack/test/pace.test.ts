import { assert, describe, it } from "@effect/vitest"
import { Clock, Effect, Fiber } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { TestClock } from "effect/testing"
import { InBackground, makeWeb, type SlackConnection } from "../src/server/adapters/web.ts"
import { MessagesAnswer } from "../src/server/domain/answers.ts"

/** When each request leaves for Slack, over a client that answers at once. */
const setup = Effect.gen(function* () {
  const left: Array<{ readonly ts: string | null; readonly at: number }> = []
  const client = HttpClient.make((request, url) =>
    Effect.map(Clock.currentTimeMillis, (at) => {
      left.push({ ts: url.searchParams.get("ts"), at })
      const body = JSON.stringify({ ok: true, messages: [] })
      return HttpClientResponse.fromWeb(request, new Response(body))
    }),
  )
  const web = yield* makeWeb.pipe(Effect.provideService(HttpClient.HttpClient, client))
  const connection: SlackConnection = {
    url: "https://slack.com/api",
    token: { _tag: "SecretHandle", name: "userToken", placeholder: "x" },
  }
  const read = (ts: string) =>
    web.read(connection, "conversations.replies", { channel: "C1", ts }, MessagesAnswer)
  return { left, read }
})

describe("the requests of one method", () => {
  it.effect("of my gestures do not wait behind the threads Daive reads again by itself", () =>
    Effect.gen(function* () {
      const { left, read } = yield* setup
      const again = yield* Effect.forEach(
        Array.from({ length: 50 }, (_, n) => `again-${n}`),
        read,
        { concurrency: "unbounded", discard: true },
      ).pipe(Effect.provideService(InBackground, true), Effect.forkChild)
      yield* TestClock.adjust("5 seconds")
      const now = yield* Clock.currentTimeMillis
      const before = left.length
      const mine = yield* Effect.forkChild(read("mine"))
      yield* TestClock.adjust("1 millis")
      assert.isBelow(before, 45)
      assert.deepStrictEqual(left.slice(before), [{ ts: "mine", at: now }])
      yield* Fiber.join(mine)
      // Those that waited have their turn, a minute later.
      yield* TestClock.adjust("2 minutes")
      yield* Fiber.join(again)
      assert.lengthOf(left, 51)
    }),
  )
})
