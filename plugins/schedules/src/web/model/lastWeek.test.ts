import { DEFAULT_LATE, type Span, type When } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { lastMissOf, lastWeekOf } from "./lastWeek.ts"

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
/** Monday 21 December 2026, 10:00 UTC. */
const NOW = Date.parse("2026-12-21T10:00:00Z")
const MIDNIGHT = Date.parse("2026-12-21T00:00:00Z")
const EVERY_DAY_AT_8: When = {
  _tag: "Days",
  days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
  at: ["08:00"],
}

const days = (count: number, start = 7): ReadonlyArray<Span> =>
  Array.from({ length: count }, (_, index) => ({
    from: MIDNIGHT - (count - index) * DAY + start * HOUR,
    to: MIDNIGHT - (count - index) * DAY + 18 * HOUR,
    after: index === 0 ? null : ("asleep" as const),
  }))

const of = (presence: ReadonlyArray<Span>) =>
  lastWeekOf({ when: EVERY_DAY_AT_8, late: DEFAULT_LATE, presence, now: NOW, zone: "UTC" })

describe("last week in Daive", () => {
  it("appears once Daive has run for a day", () => {
    expect(of([])).toEqual({ _tag: "None" })
    expect(of([{ from: NOW - 2 * HOUR, to: NOW, after: null }])).toEqual({ _tag: "None" })
  })

  it("replays the seven days before today", () => {
    const week = of(days(14))
    expect(week._tag).toBe("Week")
    if (week._tag !== "Week") return
    expect(week.days).toHaveLength(7)
    expect(week.short).toBeNull()
    expect(week.summary).toMatchObject({ of: 7, ran: 7, onTime: 7, onTimeAt: "08:00" })
  })

  it("shows only the days known", () => {
    const week = of(days(3))
    if (week._tag !== "Week") throw new Error("expected a week")
    expect(week.short).toBe(3)
    expect(week.days.map((day) => day.start)).toEqual([
      MIDNIGHT - 3 * DAY,
      MIDNIGHT - 2 * DAY,
      MIDNIGHT - DAY,
    ])
    expect(week.summary.of).toBe(3)
  })

  it("says the last miss and when Daive came back", () => {
    const presence: ReadonlyArray<Span> = [
      ...days(3).slice(0, 2),
      { from: MIDNIGHT - DAY + 21 * HOUR, to: MIDNIGHT - DAY + 22 * HOUR, after: "off" as const },
    ]
    const week = of(presence)
    expect(lastMissOf(week, presence)).toEqual({
      dueAt: MIDNIGHT - DAY + 8 * HOUR,
      why: "off",
      until: MIDNIGHT - DAY + 21 * HOUR,
    })
    expect(lastMissOf(of(days(3)), days(3))).toBeNull()
  })
})
