import { assert, describe, it } from "@effect/vitest"
import {
  addDays,
  calendarDayOf,
  daysBetween,
  hourOf,
  isCalendarDay,
  startOfDay,
} from "./CalendarDay.ts"

describe("calendar days", () => {
  it("accepts only days of the calendar", () => {
    assert.isTrue(isCalendarDay("2026-12-14"))
    assert.isTrue(isCalendarDay("2028-02-29"))
    assert.isFalse(isCalendarDay("2026-02-29"))
    assert.isFalse(isCalendarDay("2026-12-14T10:00"))
    assert.isFalse(isCalendarDay("14/12/2026"))
  })

  it("moves and counts across months and years", () => {
    assert.strictEqual(addDays("2026-12-31", 1), "2027-01-01")
    assert.strictEqual(addDays("2026-03-01", -1), "2026-02-28")
    assert.strictEqual(daysBetween("2026-12-12", "2026-12-14"), 2)
    assert.strictEqual(daysBetween("2026-12-12", "2026-12-10"), -2)
  })

  it("reads the day and the hour of a moment in a time zone", () => {
    const at = Date.UTC(2026, 11, 11, 23, 30)
    assert.strictEqual(calendarDayOf(at, "UTC"), "2026-12-11")
    assert.strictEqual(calendarDayOf(at, "Europe/Paris"), "2026-12-12")
    assert.strictEqual(calendarDayOf(at, "America/New_York"), "2026-12-11")
    assert.strictEqual(hourOf(at, "Europe/Paris"), 0)
  })

  it("finds the first moment of a day in a time zone, across a change of hour", () => {
    assert.strictEqual(startOfDay("2026-12-12", "Europe/Paris"), Date.UTC(2026, 11, 11, 23))
    assert.strictEqual(startOfDay("2026-03-29", "Europe/Paris"), Date.UTC(2026, 2, 28, 23))
    assert.strictEqual(startOfDay("2026-03-30", "Europe/Paris"), Date.UTC(2026, 2, 29, 22))
    assert.strictEqual(startOfDay("2026-12-12", "UTC"), Date.UTC(2026, 11, 12))
  })
})
