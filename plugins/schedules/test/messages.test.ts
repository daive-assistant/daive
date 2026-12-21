import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "@effect/vitest"
import { ScheduleMessages } from "../src/messages.ts"

describe("the schedules catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(ScheduleMessages)).toEqual([])
  })

  it("says why a schedule is too frequent, by what it opens", () => {
    const tooOften = ScheduleMessages.messages.en["refused.tooOften"]
    expect(tooOften({ what: "newSession" })).toBe(
      "A new session more than 4 times a day fills my sessions. Make it an agent.",
    )
    expect(tooOften({ what: "opensClaude" })).toBe(
      "At most every 15 minutes for an action that opens Claude.",
    )
  })
})
