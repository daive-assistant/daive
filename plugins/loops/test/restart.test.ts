import { join } from "node:path"
import { coreClient, pluginClient, sandboxClient } from "@daive/sandbox/testing"
import { isEnded } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { SLEEP_MINUTES } from "../src/sandbox/index.ts"
import { LoopsPlugin, spentUsd } from "../src/shared/index.ts"
import {
  held,
  launch,
  loopUntil,
  onHome,
  onReady,
  roundsOf,
  runUntil,
  TESTS_PASS,
  valuesOf,
} from "./fixtures/app.ts"

// The real app, real git and real commands, started twice: slower than the default under load.
vi.setConfig({ testTimeout: 120_000 })

/** `body` on a home of its own, kept between the sandboxes it starts on it. */
const onAHome = <A, E, R>(body: (home: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-loops-restart-" })
    return yield* body(home)
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** Moves the sandbox's clock on by `by`. */
const clock = (by: string) =>
  Effect.gen(function* () {
    yield* (yield* sandboxClient).Happen({ cue: "core/clock", args: { by } })
  })

const ofRun = (id: string) => (loop: { readonly run: string }) => loop.run === id

describe("a loop at rest, asleep or cut", () => {
  it.live("at rest, it starts again on time after a restart", () =>
    onAHome((home) =>
      Effect.gen(function* () {
        const id = yield* onHome(
          home,
          Effect.gen(function* () {
            const id = yield* launch({ ...TESTS_PASS, every: 60 })
            const resting = yield* loopUntil(id, (loop) => loop.resting !== null)
            assert.strictEqual(resting.resting?.why, "every")
            assert.deepStrictEqual(valuesOf(resting), [14, 11])
            yield* runUntil(id, (run) => run.status === "waiting")
            return id
          }),
        )
        yield* onHome(
          home,
          Effect.gen(function* () {
            // Followed again: still at rest, the same wait, until its time.
            const waiting = yield* runUntil(id, (run) => run.status === "waiting")
            assert.isTrue(
              waiting.waits.some((wait) => wait._tag === "Kind" && wait.id === "rest-2"),
            )
            const still = yield* loopUntil(id, ofRun(id))
            assert.deepStrictEqual(valuesOf(still), [14, 11])
            yield* clock("61 minutes")
            const again = yield* loopUntil(id, (loop) => roundsOf(loop).length === 3)
            assert.strictEqual(roundsOf(again)[2]?.n, 2)
            const next = yield* loopUntil(
              id,
              (loop) => loop.resting !== null && (roundsOf(loop)[2]?.endedAt ?? null) !== null,
            )
            assert.deepStrictEqual(valuesOf(next), [14, 11, 11])
            // An hour of planned rest counts toward its hours.
            assert.isAtLeast(next.restedMs, 59 * 60_000)
            yield* (yield* coreClient).StopRun({ id })
          }),
        )
      }),
    ),
  )

  it.live("its file unreadable: it measures again, its dollars from the run's usage", () =>
    onAHome((home) =>
      Effect.gen(function* () {
        const { id, cost } = yield* onHome(
          home,
          Effect.gen(function* () {
            const id = yield* launch({ ...TESTS_PASS, every: 60 })
            yield* loopUntil(id, (loop) => loop.resting !== null)
            const waiting = yield* runUntil(id, (run) => run.status === "waiting")
            return { id, cost: waiting.usage?.costUsd ?? 0 }
          }),
        )
        assert.isAbove(cost, 0)
        // Its file, broken while Daive was off.
        const fs = yield* FileSystem.FileSystem
        const all = yield* fs.readDirectory(home, { recursive: true })
        const file = all.find((one) => one.endsWith(join("loops", "runs", `${id}.json`)))
        assert.isDefined(file)
        yield* fs.writeFileString(join(home, file ?? ""), "{ not json")
        yield* onHome(
          home,
          Effect.gen(function* () {
            // Started again empty: round 0 measures where it stands, and carries what it spent.
            const again = yield* loopUntil(
              id,
              (loop) => loop.run === id && (roundsOf(loop)[0]?.endedAt ?? null) !== null,
            )
            assert.deepStrictEqual(valuesOf(again).slice(0, 1), [11])
            assert.strictEqual(roundsOf(again)[0]?.usd, cost)
            assert.isAtLeast(spentUsd(again), cost)
            yield* (yield* coreClient).StopRun({ id })
          }),
        )
      }),
    ),
  )

  it.live("three hours off: one round, late, never a catch-up", () =>
    onAHome((home) =>
      Effect.gen(function* () {
        const id = yield* onHome(
          home,
          Effect.gen(function* () {
            const id = yield* launch({ ...TESTS_PASS, every: 60 })
            yield* loopUntil(id, (loop) => loop.resting !== null)
            yield* runUntil(id, (run) => run.status === "waiting")
            return id
          }),
        )
        yield* onHome(
          home,
          Effect.gen(function* () {
            yield* runUntil(id, (run) => run.status === "waiting")
            yield* clock("3 hours")
            const next = yield* loopUntil(
              id,
              (loop) => loop.resting !== null && (roundsOf(loop)[2]?.endedAt ?? null) !== null,
            )
            // One round, two hours late; the next is an hour after it, not at once.
            assert.deepStrictEqual(valuesOf(next), [14, 11, 11])
            assert.isAtLeast(roundsOf(next)[2]?.lateMs ?? 0, 110 * 60_000)
            assert.strictEqual(next.resting?.why, "every")
            const second = roundsOf(next)[2]?.startedAt ?? 0
            assert.strictEqual(next.resting?.until, second + 60 * 60_000)
            yield* (yield* coreClient).StopRun({ id })
          }),
        )
      }),
    ),
  )

  it.live("cut mid-round: interrupted, then Resume measures and does it again", () =>
    onAHome((home) =>
      Effect.gen(function* () {
        const id = yield* onHome(
          home,
          Effect.gen(function* () {
            const sandbox = yield* sandboxClient
            yield* sandbox.PlayConversation({ conversation: "loop-held", action: "loop:new" })
            const id = yield* launch(TESTS_PASS)
            yield* runUntil(id, (run) => run.sessions.length > 0)
            yield* held
            return id
          }),
        )
        yield* onHome(
          home,
          Effect.gen(function* () {
            const core = yield* coreClient
            const cut = yield* runUntil(
              id,
              (run) => isEnded(run.status) || run.status === "interrupted",
            )
            assert.strictEqual(cut.status, "interrupted")
            const before = yield* loopUntil(id, ofRun(id))
            assert.strictEqual(roundsOf(before).at(-1)?.n, 1)
            assert.isNull(roundsOf(before).at(-1)?.endedAt ?? null)
            yield* core.ResumeRun({ id })
            // Measured first, then round 1 again: under the same number, never a round 2 for it.
            const again = yield* loopUntil(
              id,
              (loop) => roundsOf(loop).length >= 2 && (roundsOf(loop)[1]?.endedAt ?? null) !== null,
            )
            assert.deepStrictEqual(
              roundsOf(again)
                .map((one) => one.n)
                .slice(0, 2),
              [0, 1],
            )
            yield* core.StopRun({ id })
          }),
        )
      }),
    ),
  )

  it.live("asleep: the round ends there; after a restart, its wake-up opens the next", () =>
    onAHome((home) =>
      Effect.gen(function* () {
        const id = yield* onHome(
          home,
          Effect.gen(function* () {
            const sandbox = yield* sandboxClient
            yield* sandbox.PlayConversation({ conversation: "loop-sleeps", action: "loop:new" })
            const id = yield* launch(TESTS_PASS)
            const resting = yield* loopUntil(id, (loop) => loop.resting?.why === "claude")
            const first = roundsOf(resting)[1]
            assert.strictEqual(first?.mark, "waits")
            // A sleep closes the round, unmeasured.
            assert.isNull(first?.measure ?? null)
            assert.isNotNull(first?.sleep ?? null)
            yield* runUntil(id, (run) => run.status === "waiting")
            return id
          }),
        )
        yield* onHome(
          home,
          Effect.gen(function* () {
            yield* runUntil(id, (run) => run.status === "waiting")
            yield* clock(`${SLEEP_MINUTES + 1} minutes`)
            const done = yield* runUntil(id, (run) => isEnded(run.status))
            assert.strictEqual(done.status, "succeeded")
            const loop = yield* loopUntil(id, ofRun(id))
            const woke = roundsOf(loop)[2]
            assert.strictEqual(woke?.by, "wake")
            assert.deepStrictEqual(valuesOf(loop), [14, null, 0])
            // Claude's sleep is a planned rest: it counts toward its hours.
            assert.isAtLeast(loop.restedMs, 29 * 60_000)
          }),
        )
      }),
    ),
  )

  it.live("asleep, Round now stops the sleep and opens the next round", () =>
    onReady(
      Effect.gen(function* () {
        const sandbox = yield* sandboxClient
        const loops = yield* pluginClient(LoopsPlugin)
        yield* sandbox.PlayConversation({ conversation: "loop-sleeps", action: "loop:new" })
        const id = yield* launch(TESTS_PASS)
        yield* loopUntil(id, (loop) => loop.resting?.why === "claude")
        yield* loops.OrderLoop({ run: id, order: "now" })
        const done = yield* runUntil(id, (run) => isEnded(run.status))
        assert.strictEqual(done.status, "succeeded")
        const loop = yield* loopUntil(id, ofRun(id))
        assert.strictEqual(roundsOf(loop)[2]?.by, "loop")
        assert.deepStrictEqual(valuesOf(loop), [14, null, 0])
      }),
    ),
  )

  it.live("its session closed: the next round opens a new one", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const id = yield* launch({ ...TESTS_PASS, every: 60 })
        const resting = yield* loopUntil(id, (loop) => loop.resting !== null)
        const first = resting.session ?? ""
        yield* core.CloseSession({ id: first, worktree: "keep" })
        yield* clock("61 minutes")
        const next = yield* loopUntil(id, (loop) => (roundsOf(loop)[2]?.endedAt ?? null) !== null)
        const second = roundsOf(next)[2]
        assert.notStrictEqual(second?.session, first)
        // A new session, not a new tack.
        assert.isFalse(second?.newTack)
        yield* core.StopRun({ id })
      }),
    ),
  )
})
