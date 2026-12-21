import { assert, describe, it } from "@effect/vitest"
import { REDIRECT_SAY, redirectOf, WAKE_UPS } from "./redirect.ts"

describe("what a session reads when it calls a wake-up of Claude Code's own", () => {
  it("refuses ScheduleWakeup and CronCreate, and leaves CronList and CronDelete free", () => {
    assert.deepStrictEqual(redirectOf.tools, ["ScheduleWakeup", "CronCreate"])
    assert.deepStrictEqual(WAKE_UPS, redirectOf.tools)
  })

  it("names the loop to launch when the session has core_launch", () => {
    assert.strictEqual(redirectOf.say(new Set(["core_launch", "core_sleep_until"])), REDIRECT_SAY)
    assert.include(REDIRECT_SAY, 'call core_launch with action "loop:new"')
    assert.include(REDIRECT_SAY, 'until ("# failed = 0")')
  })

  it("says nothing when it cannot launch", () => {
    assert.isNull(redirectOf.say(new Set(["core_sleep_until"])))
  })
})
