import { conversation, step } from "@daive/sdk/sandbox"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber } from "effect"
import { quotaAt } from "../../../../src/server/sessions/adapters/scripted/quota.ts"
import { conversationsById } from "../../../../src/server/sessions/adapters/scripted/ScriptedClaudeCode.ts"
import { ScriptedHub } from "../../../../src/server/sessions/index.ts"

const plain = (id: string, action?: string) =>
  conversation(id, {
    ...(action === undefined ? {} : { plays: { action } }),
    turns: [[step.say(id)]],
  })

describe("the conversations of a sandbox", () => {
  const core = [plain("echo")]
  const plugins = [plain("fix-ci", "agent:fix-ci")]

  it("loads the core's, then the plugins'", () => {
    assert.deepStrictEqual([...conversationsById(core, plugins).keys()], ["echo", "fix-ci"])
  })

  it("refuses an id given twice", () => {
    assert.throws(() => conversationsById(core, [plain("echo")]), /echo/)
  })
})

describe("the next session bound to a conversation", () => {
  const hub = () => {
    const held = new ScriptedHub()
    held.conversations = new Set(["review-security", "review-tests", "echo"])
    return held
  }

  it("with an action, binds only the next session of that action", () => {
    const held = hub()
    assert.isTrue(held.playNext("review-security", "agent:review-security"))
    assert.isTrue(held.playNext("review-tests", "agent:review-tests"))
    assert.isNull(held.takeNext())
    assert.isNull(held.takeNext("agent:review"))
    assert.strictEqual(held.takeNext("agent:review-tests"), "review-tests")
    assert.strictEqual(held.takeNext("agent:review-security"), "review-security")
    // Taken once.
    assert.isNull(held.takeNext("agent:review-security"))
  })

  it("without one, binds the next session, whatever its action, once", () => {
    const held = hub()
    assert.isTrue(held.playNext("echo"))
    assert.strictEqual(held.takeNext("agent:review"), "echo")
    assert.isNull(held.takeNext())
  })

  it("refuses a conversation it lacks", () => {
    assert.isFalse(hub().playNext("nothing", "agent:review"))
  })

  it("asked twice for one action, binds its next two sessions, in order", () => {
    const held = hub()
    assert.isTrue(held.playNext("review-security", "agent:review"))
    assert.isTrue(held.playNext("echo", "agent:review"))
    assert.strictEqual(held.takeNext("agent:review"), "review-security")
    assert.strictEqual(held.takeNext("agent:review"), "echo")
    assert.isNull(held.takeNext("agent:review"))
  })
})

describe("what waits for a cue", () => {
  it.effect("is released one at a time, the oldest first, by releaseOne", () =>
    Effect.gen(function* () {
      const held = new ScriptedHub()
      const ended: Array<string> = []
      const waiter = (name: string) =>
        held.wait("queue-hold").pipe(Effect.andThen(Effect.sync(() => ended.push(name))))
      const first = yield* Effect.forkChild(waiter("first"))
      yield* Effect.yieldNow
      const second = yield* Effect.forkChild(waiter("second"))
      yield* Effect.yieldNow
      assert.isTrue(yield* held.releaseOne("queue-hold"))
      yield* Fiber.join(first)
      assert.deepStrictEqual(ended, ["first"])
      assert.deepStrictEqual(held.waitedFor, ["queue-hold"])
      assert.isTrue(yield* held.releaseOne("queue-hold"))
      yield* Fiber.join(second)
      assert.deepStrictEqual(ended, ["first", "second"])
      assert.isFalse(yield* held.releaseOne("queue-hold"))
      assert.deepStrictEqual(held.waitedFor, [])
    }),
  )
})

describe("the quota of a sandbox", () => {
  const now = Date.parse("2026-12-14T09:00:00Z")

  it("climbs with the session, the week and Fable's window staying", () => {
    assert.deepStrictEqual(
      quotaAt(now).map((one) => [one.kind, one.model, one.utilization]),
      [
        ["session", null, Math.floor((Math.floor(now / 60_000) % 300) / 3)],
        ["week", null, 64],
        ["model", "Fable", 91],
      ],
    )
  })

  it("opens the session's window when it was made, whatever the hour", () => {
    // Made at 4 h 50 of a window of the clock: the session's is at nothing, not at 96 %.
    const since = Date.parse("2026-12-14T04:50:00Z")
    const [session] = quotaAt(since + 60_000, null, since)
    assert.deepStrictEqual(
      [session?.utilization, session?.resetsAt],
      [0, since + 5 * 3_600_000],
    )
    assert.strictEqual(quotaAt(since + 4 * 3_600_000, null, since)[0]?.utilization, 80)
    assert.strictEqual(quotaAt(since + 5 * 3_600_000, null, since)[0]?.utilization, 0)
  })

  it("is reached until the time it was set to, then moves again", () => {
    const until = now + 3_600_000
    const [session] = quotaAt(now, until)
    assert.deepStrictEqual([session?.utilization, session?.resetsAt], [100, until])
    assert.isBelow(quotaAt(until + 60_000, until)[0]?.utilization ?? 100, 100)
  })
})
