import { conversation, step } from "@daive/sdk/sandbox"
import { assert, describe, it } from "@effect/vitest"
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
})
