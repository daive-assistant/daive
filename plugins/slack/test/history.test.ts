import { serveFake } from "@daive/sandbox/testing"
import { assert, describe, it } from "@effect/vitest"
import { Effect, SubscriptionRef } from "effect"
import { FetchHttpClient } from "effect/http"
import slack from "../src/sandbox/index.ts"
import {
  FAKE_USER_TOKEN,
  type FakeMessage,
  FakeSlack,
  initialWorld,
  ME,
  tsOf,
  WORLD_KEY,
} from "../src/sandbox/world.ts"
import { makeWeb, type SlackConnection } from "../src/server/adapters/web.ts"
import { makeHistory } from "../src/server/application/history.ts"

const HOUR = 60 * 60_000
const channel = "C0BACKEND"

/** What was written in #backend, read on a fake of its own that holds `messages` there alone. */
const setup = (messages: (ago: (hours: number) => string) => ReadonlyArray<FakeMessage>) =>
  Effect.gen(function* () {
    const now = Date.now()
    const ago = (hours: number) => tsOf(now - hours * HOUR)
    const fake = yield* serveFake(slack)
    const world = yield* fake.store.ref(WORLD_KEY, FakeSlack, () => initialWorld(now))
    yield* SubscriptionRef.update(world, (held) => ({ ...held, messages: messages(ago) }))
    const history = makeHistory(yield* makeWeb.pipe(Effect.provide(FetchHttpClient.layer)))
    const connection: SlackConnection = {
      url: `${fake.url}/api`,
      token: { _tag: "SecretHandle", name: "userToken", placeholder: FAKE_USER_TOKEN },
    }
    const since = (hours: number, more: Partial<Parameters<(typeof history)["since"]>[1]> = {}) =>
      history.since(connection, {
        channel,
        since: now - hours * HOUR,
        olderThreads: [],
        maxPages: 20,
        maxThreads: 20,
        ...more,
      })
    return { ago, since }
  })

const wrote = (ts: string, text: string, thread: string | null = null, user = "U0LEO") => ({
  channel,
  ts,
  user,
  text,
  thread,
})

describe("a channel read again", () => {
  it.live("gives what was written since, in the threads of before too, the oldest first", () =>
    Effect.gen(function* () {
      const { ago, since } = yield* setup((ago) => [
        wrote(ago(100), "long ago", null, ME),
        wrote(ago(4), "in a thread of long ago", ago(100)),
        wrote(ago(20), "yesterday"),
        wrote(ago(19), "answered then", ago(20)),
        wrote(ago(3), "and now", ago(20)),
        wrote(ago(2), "a last one"),
      ])
      const texts = (read: Effect.Success<ReturnType<typeof since>>) =>
        read.messages.map((one) => one.text)
      const plain = yield* since(5)
      assert.deepStrictEqual(texts(plain), ["and now", "a last one"])
      assert.deepStrictEqual([plain.leftOut, plain.more], [0, false])

      // A thread too old for Slack to say that it moved is read when it is known; one that is
      // gone holds nothing back.
      const known = yield* since(5, { olderThreads: [ago(100), ago(200)] })
      assert.deepStrictEqual(texts(known), ["in a thread of long ago", "and now", "a last one"])
      // Whose thread it is, as the live connection says it.
      assert.strictEqual(known.messages[0]?.parent, ME)

      const fewer = yield* since(5, { maxThreads: 0 })
      assert.deepStrictEqual(texts(fewer), ["a last one"])
      assert.deepStrictEqual([fewer.leftOut, fewer.more], [2, true])
    }).pipe(Effect.scoped),
  )

  it.live("is read page after page, and says when it stopped before the end", () =>
    Effect.gen(function* () {
      const { since } = yield* setup((ago) =>
        Array.from({ length: 450 }, (_, n) => wrote(ago(1 + n / 1000), `message ${n}`)),
      )
      const all = yield* since(3)
      assert.deepStrictEqual([all.messages.length, all.more], [450, false])
      const cut = yield* since(3, { maxPages: 1 })
      assert.deepStrictEqual([cut.messages.length, cut.more], [200, true])
    }).pipe(Effect.scoped),
  )
})
