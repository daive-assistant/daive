import {
  AssistantText,
  type SessionEntry as Entry,
  type Session,
  SessionEntry,
  type SessionEvent,
  type SessionGlimpse,
  UserMessage,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Clock, Effect, Fiber, Layer, PubSub, Ref, Stream, SubscriptionRef } from "effect"
import { TestClock } from "effect/testing"
import { Redactor } from "../../../src/server/platform/index.ts"
import {
  GLIMPSE_EVERY_MS,
  GLIMPSES_IDLE_MS,
  Glimpses,
  HeldSessions,
} from "../../../src/server/sessions/index.ts"

/*
 * The shared reader of the glimpses on the test clock (spec 10, step 3): nothing runs while nobody
 * watches, a session's glimpse leaves twice a second at most, a removed session's leaves empty.
 * `Glimpses.rpc.test.ts` proves the same service over the WebSocket, with the scripted Claude Code.
 */

const entry = (seq: number, event: SessionEvent) => new SessionEntry({ seq, at: seq, event })
const said = (seq: number, text = `line ${seq}`) => entry(seq, new AssistantText({ text }))

/** The few parts of `HeldSessions` the glimpses read, and what tells whether someone reads them. */
const fakeSessions = (
  memory: ReadonlyArray<{ sessionId: string; entries: ReadonlyArray<Entry> }>,
) =>
  Effect.gen(function* () {
    const hub = yield* PubSub.unbounded<{ sessionId: string; entry: Entry }>()
    /** How many read the events now. */
    const readers = yield* Ref.make(0)
    const held = yield* SubscriptionRef.make<ReadonlyArray<Session>>(
      memory.map(({ sessionId }) => ({ id: sessionId }) as Session),
    )
    const events = Stream.unwrap(
      Effect.as(
        Effect.acquireRelease(
          Ref.update(readers, (n) => n + 1),
          () => Ref.update(readers, (n) => n - 1),
        ),
        Stream.fromPubSub(hub),
      ),
    )
    const sessions = {
      events,
      inMemory: Effect.succeed(memory),
      changes: SubscriptionRef.changes(held),
    } as unknown as HeldSessions["Service"]
    const layer = Glimpses.layer.pipe(
      Layer.provide(Layer.merge(Layer.succeed(HeldSessions, sessions), Redactor.layer)),
    )
    const publish = (sessionId: string, one: Entry) =>
      PubSub.publish(hub, { sessionId, entry: one })
    return { layer, readers, held, publish }
  })

/** What a watcher of the glimpses received so far, and its fiber. */
const watching = Effect.gen(function* () {
  const glimpses = yield* Glimpses
  const received = yield* Ref.make<ReadonlyArray<SessionGlimpse>>([])
  /** When each was received, on the test clock. */
  const times = yield* Ref.make<ReadonlyArray<number>>([])
  const fiber = yield* glimpses.watch.pipe(
    Stream.runForEach((glimpse) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        yield* Ref.update(times, (all) => [...all, now])
        yield* Ref.update(received, (all) => [...all, glimpse])
      }),
    ),
    Effect.forkChild,
  )
  yield* settle
  return { received, times, fiber }
})

/** Lets the forked fibers run what they can at this instant. */
const settle = TestClock.adjust(0)

describe("Glimpses", () => {
  it.effect("reads nothing while nobody watches, and stops 10 s after the last watcher", () =>
    Effect.gen(function* () {
      const fake = yield* fakeSessions([{ sessionId: "s1", entries: [] }])
      yield* Effect.gen(function* () {
        yield* fake.publish("s1", said(1))
        yield* settle
        assert.strictEqual(yield* Ref.get(fake.readers), 0)

        const first = yield* watching
        const second = yield* watching
        assert.strictEqual(yield* Ref.get(fake.readers), 1, "one reader for every watcher")
        yield* Fiber.interrupt(first.fiber)
        yield* Fiber.interrupt(second.fiber)
        yield* TestClock.adjust(GLIMPSES_IDLE_MS - 1)
        assert.strictEqual(yield* Ref.get(fake.readers), 1, "kept a while after the last")
        yield* TestClock.adjust(1)
        yield* settle
        assert.strictEqual(yield* Ref.get(fake.readers), 0)
      }).pipe(Effect.provide(fake.layer))
    }),
  )

  it.effect("sends first what the sessions hold in memory, one per session with lines", () =>
    Effect.gen(function* () {
      const fake = yield* fakeSessions([
        { sessionId: "s1", entries: Array.from({ length: 12 }, (_, index) => said(index + 1)) },
        { sessionId: "s2", entries: [entry(1, new UserMessage({ text: "hello" }))] },
      ])
      yield* Effect.gen(function* () {
        const { received } = yield* watching
        const all = yield* Ref.get(received)
        assert.deepStrictEqual(
          all.map((glimpse) => glimpse.id),
          ["s1"],
        )
        assert.deepStrictEqual(
          all[0]?.lines.map((row) => row.seq),
          [5, 6, 7, 8, 9, 10, 11, 12],
        )
      }).pipe(Effect.provide(fake.layer))
    }),
  )

  it.effect(
    "sends a session's first line at once, then twice a second at most, the last winning",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeSessions([{ sessionId: "s1", entries: [] }])
        yield* Effect.gen(function* () {
          const { received, times } = yield* watching
          yield* fake.publish("s1", said(1))
          yield* settle
          assert.strictEqual((yield* Ref.get(received)).length, 1, "the first line, at once")

          // A line every 50 ms for 2 s: four sends at most, each the last value then.
          for (let seq = 2; seq <= 41; seq++) {
            yield* fake.publish("s1", said(seq))
            yield* TestClock.adjust(50)
          }
          yield* TestClock.adjust(GLIMPSE_EVERY_MS)
          const all = yield* Ref.get(received)
          assert.isAtMost(all.length, 1 + 2000 / GLIMPSE_EVERY_MS + 1)
          assert.isAtLeast(all.length, 4, "it keeps sending while the session works")
          const at = yield* Ref.get(times)
          for (let index = 1; index < at.length; index++) {
            assert.isAtLeast((at[index] ?? 0) - (at[index - 1] ?? 0), GLIMPSE_EVERY_MS)
          }
          const sentAt = all.map((glimpse) => glimpse.lines.at(-1)?.seq ?? 0)
          assert.strictEqual(sentAt.at(-1), 41, "the last line leaves in the end")
          assert.isTrue(
            all.every((glimpse) => glimpse.id === "s1"),
            "only the session that changed",
          )
        }).pipe(Effect.provide(fake.layer))
      }),
  )

  it.effect("holds each session to its own pace", () =>
    Effect.gen(function* () {
      const fake = yield* fakeSessions([
        { sessionId: "s1", entries: [] },
        { sessionId: "s2", entries: [] },
      ])
      yield* Effect.gen(function* () {
        const { received } = yield* watching
        yield* fake.publish("s1", said(1))
        yield* fake.publish("s1", said(2))
        yield* fake.publish("s2", said(1))
        yield* settle
        assert.deepStrictEqual(
          (yield* Ref.get(received)).map((glimpse) => [glimpse.id, glimpse.lines.length]),
          [
            ["s1", 1],
            ["s2", 1],
          ],
        )
        yield* TestClock.adjust(GLIMPSE_EVERY_MS)
        assert.deepStrictEqual(
          (yield* Ref.get(received)).map((glimpse) => [glimpse.id, glimpse.lines.length]),
          [
            ["s1", 1],
            ["s2", 1],
            ["s1", 2],
          ],
        )
      }).pipe(Effect.provide(fake.layer))
    }),
  )

  it.effect("sends a removed session's glimpse once more, empty", () =>
    Effect.gen(function* () {
      const fake = yield* fakeSessions([{ sessionId: "s1", entries: [said(1)] }])
      yield* Effect.gen(function* () {
        const { received } = yield* watching
        yield* SubscriptionRef.set(fake.held, [])
        yield* settle
        const all = yield* Ref.get(received)
        assert.deepStrictEqual(
          all.map((glimpse) => [glimpse.id, glimpse.lines.length]),
          [
            ["s1", 1],
            ["s1", 0],
          ],
        )
      }).pipe(Effect.provide(fake.layer))
    }),
  )
})
