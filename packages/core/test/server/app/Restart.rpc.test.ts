import { Sessions } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber, FileSystem, Schedule, Stream } from "effect"
import { ClaudeCodeCalls, TestApp } from "../../../src/testing/index.ts"

describe("a restart of Daive", () => {
  it.live(
    "brings back the sessions it held, a working one as interrupted",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
        const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
        /** A Daive on `home`: built again, a Daive that restarted. */
        const daive = TestApp({ home })

        const [working, quiet] = yield* Effect.gen(function* () {
          const sessions = yield* Sessions
          const working = yield* sessions.create({ cwd: folder, title: "Working" })
          const quiet = yield* sessions.create({ cwd: folder, title: "Quiet" })
          yield* sessions.send(working.id, "hang")
          yield* sessions.send(working.id, "queued")
          const running = yield* sessions.get(working.id)
          assert.strictEqual(running.status, "running")
          assert.strictEqual(running.queued.length, 1)
          return [working.id, quiet.id] as const
        }).pipe(Effect.provide(daive), Effect.scoped)

        yield* Effect.gen(function* () {
          const sessions = yield* Sessions
          const back = yield* sessions.get(working)
          assert.strictEqual(back.status, "interrupted")
          assert.isFalse(back.live)
          assert.isTrue(back.started)
          // What waited for the cut turn is not sent by itself.
          assert.deepStrictEqual(back.queued, [])
          assert.strictEqual((yield* sessions.get(quiet)).status, "idle")

          // Daive kept no conversation: it reads again what Claude Code kept (the message the cut
          // turn answered), and says what happened.
          const entries = yield* sessions.watch(working).pipe(Stream.take(2), Stream.runCollect)
          assert.deepStrictEqual(
            entries.map(({ seq, event }) => [seq, event._tag]),
            [
              [1, "UserMessage"],
              [2, "SessionNotice"],
            ],
          )
          // What came from the transcript says so: its time is the rebuild's.
          assert.deepStrictEqual(
            entries.map((entry) => entry.rebuilt === true),
            [true, false],
          )

          // Nothing started again by itself; the next message resumes the same conversation.
          yield* sessions.send(working, "continue")
          const opened = (yield* ClaudeCodeCalls).opened.at(-1)
          assert.strictEqual(opened?.sessionId, working)
          assert.isTrue(opened?.resume)
        }).pipe(Effect.provide(daive), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    // Two Daives start one after the other: more than the default 5 s under a full run.
    30_000,
  )

  it.live(
    "counts once the answers a resumed session's total already carries",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
        const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
        const daive = TestApp({ home })
        /** The `TurnFinished` that ends the next answer of `id`, after `text`. */
        const answer = (id: string, text: string) =>
          Effect.gen(function* () {
            const sessions = yield* Sessions
            const ends = yield* sessions.watch(id).pipe(
              Stream.filter((entry) => entry.event._tag === "TurnFinished" && !entry.rebuilt),
              Stream.take(1),
              Stream.runCollect,
              Effect.forkScoped,
            )
            yield* sessions.send(id, text)
            const [ended] = yield* Fiber.join(ends)
            return ended?.event._tag === "TurnFinished" ? ended.event : null
          })

        const id = yield* Effect.gen(function* () {
          const session = yield* (yield* Sessions).create({ cwd: folder, title: "Costs" })
          const first = yield* answer(session.id, "hello")
          assert.strictEqual(first?.costUsd, 0.01)
          assert.strictEqual(first?.reportedUsd, 0.01)
          assert.deepStrictEqual(first?.usage?.models.scripted, {
            input: 1_200,
            output: 300,
            cacheRead: 9_000,
            cacheWrite: 0,
            webSearches: 0,
            costUsd: 0.01,
          })
          return session.id
        }).pipe(Effect.provide(daive), Effect.scoped)

        // The resumed process carries on from the total its transcript saved, as the SDK says.
        yield* Effect.gen(function* () {
          const again = yield* answer(id, "again")
          assert.strictEqual(again?.reportedUsd, 0.02)
          assert.strictEqual(again?.costUsd, 0.02)
          // The session's own total follows its TurnFinished.
          const sessions = yield* Sessions
          const total = yield* sessions.get(id).pipe(
            Effect.map((session) => session.costUsd),
            Effect.repeat({ until: (usd) => usd !== 0.01, schedule: Schedule.spaced("10 millis") }),
            Effect.timeout("2 seconds"),
          )
          assert.strictEqual(total, 0.02)
        }).pipe(Effect.provide(daive), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )

  it.live("titles a session resumed from Claude Code by reference, never by its summary", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-restart-" })
      const folder = yield* fs.makeTempDirectoryScoped({ prefix: "daive-folder-" })
      const daive = TestApp({ home })
      const id = yield* Effect.gen(function* () {
        const sessions = yield* Sessions
        const one = yield* sessions.create({ cwd: folder, title: "What I first asked" })
        yield* sessions.send(one.id, "hi")
        return one.id
      }).pipe(Effect.provide(daive), Effect.scoped)
      // Daive forgot it; Claude Code still keeps it, with a summary.
      yield* fs.remove(`${home}/sessions.json`)

      yield* Effect.gen(function* () {
        const sessions = yield* Sessions
        const [past] = yield* sessions.past(10)
        assert.strictEqual(past?.id, id)
        assert.strictEqual(past?.title, "What I first asked")
        const resumed = yield* sessions.resume(id)
        assert.notInclude(resumed.title, "What I first asked")
        assert.include(resumed.title, id.slice(0, 8))
      }).pipe(Effect.provide(daive), Effect.scoped)
      assert.notInclude(yield* fs.readFileString(`${home}/sessions.json`), "What I first asked")
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
