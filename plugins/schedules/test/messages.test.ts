import { copyIssues, formatters } from "@daive/sdk/i18n"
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

  it("says the line above Create in the exact words of screen 2", () => {
    const en = ScheduleMessages.messages.en
    expect(en["start.dryRun"]).toBe(
      "Starts as a dry run: what it would send through Daive is kept, not sent.",
    )
    expect(en["start.dryRunScript"]).toBe(
      "Starts as a dry run: Daive holds what it sends through Daive. Its own code runs for real.",
    )
    expect(en["start.ask"]).toBe(
      "Asks me first each time: this kind of action cannot run as a dry run.",
    )
    expect(en["start.once"]).toBe("Runs once.")
    expect(en["start.noWhen"]).toBe(
      "When? Try “every weekday at 9”, “every 15 minutes” or “tomorrow at 14:00”.",
    )
    expect(en["issue.tooOftenSession"]).toBe(
      "A new session more than 4 times a day fills my sessions. Make it an agent.",
    )
    expect(en["issue.tooOftenClaude"]).toBe(
      "At most every 15 minutes for an action that opens Claude.",
    )
    // A script's line never says that it writes nothing.
    const all: ReadonlyArray<unknown> = Object.values(en)
    expect(all.some((one) => typeof one === "string" && one.includes("writes nothing"))).toBe(false)
  })

  it("counts what did not happen, never a line each", () => {
    const en = ScheduleMessages.messages.en
    const f = formatters("en")
    expect(en["agenda.skipped"]({ n: 2, why: "its last run had not ended" }, f)).toBe(
      "Skipped 2 times: its last run had not ended",
    )
    expect(en["agenda.missed"]({ n: 1, until: "9:10 PM" }, f)).toBe(
      "Missed once: Daive was not running until 9:10 PM",
    )
    expect(en["agenda.ranMany"]({ n: 26, failed: 1 }, f)).toBe("26 times, 1 failed")
    expect(en["agenda.more"]({ n: 34 }, f)).toBe("and 34 more")
    expect(en["sentence.late"]({ minutes: 720 }, f)).toBe(
      "At its time, or as soon as Daive runs after that, up to 12 hours late.",
    )
    expect(en["volume.perDay"]({ n: 1 }, f)).toBe("1 run a day")
    expect(en["volume.perDay"]({ n: 45 }, f)).toBe("45 runs a day")
    expect(en["volume.perWeek"]({ n: 1 }, f)).toBe("1 run a week")
  })
})
