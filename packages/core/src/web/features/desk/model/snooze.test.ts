import { describe, expect, it } from "vitest"
import { snoozeChoiceOf, snoozeChoices } from "./snooze.ts"

/** A local time: the zone of the machine, as the menu reads it. */
const local = (hour: number, minute = 0): number => new Date(2026, 5, 10, hour, minute).getTime()

describe("snoozeChoices", () => {
  it("offers an hour, this evening and tomorrow morning before 5:00 PM", () => {
    const choices = snoozeChoices(local(14, 29))
    expect(choices.map((choice) => [choice.key, choice.id])).toEqual([
      ["1", "hour"],
      ["2", "evening"],
      ["3", "tomorrow"],
    ])
    expect(choices.map((choice) => choice.until)).toEqual([
      local(15, 29),
      local(18),
      new Date(2026, 5, 11, 9).getTime(),
    ])
  })

  it("leaves the evening out from 5:00 PM, and keeps the other keys", () => {
    const choices = snoozeChoices(local(17))
    expect(choices.map((choice) => [choice.key, choice.id])).toEqual([
      ["1", "hour"],
      ["3", "tomorrow"],
    ])
    expect(snoozeChoiceOf(choices, "2")).toBeNull()
    expect(snoozeChoiceOf(choices, "3")?.id).toBe("tomorrow")
  })

  it("reads tomorrow across the end of a month", () => {
    const now = new Date(2026, 5, 30, 23, 50).getTime()
    expect(snoozeChoices(now).at(-1)?.until).toBe(new Date(2026, 6, 1, 9).getTime())
  })
})
