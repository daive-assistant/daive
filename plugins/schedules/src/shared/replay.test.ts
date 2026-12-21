import { DEFAULT_LATE, type Span, type When } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { replay, summaryOf, usualAt, wallOf } from "./replay.ts"

const ZONE = "UTC"
const H = 60 * 60 * 1000
const M = 60 * 1000
const DAY = 24 * H
/** Monday 7 December 2026, 00:00 UTC. */
const MON = Date.UTC(2026, 11, 7)
const at = (day: number, hours: number, minutes = 0) => MON + day * DAY + hours * H + minutes * M

const WEEKDAYS_AT_8: When = {
  _tag: "Days",
  days: ["mon", "tue", "wed", "thu", "fri"],
  at: ["08:00"],
}
const EVERY_DAY_AT_8: When = {
  _tag: "Days",
  days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
  at: ["08:00"],
}

/** Daive ran each day of `days` from `from` to `to` (hours), the machine asleep between. */
const daysOf = (days: ReadonlyArray<number>, from = 7.75, to = 18.5): ReadonlyArray<Span> =>
  days.map((day, index) => ({
    from: at(day, from),
    to: at(day, to),
    after: index === 0 ? null : "asleep",
  }))

describe("replay", () => {
  it("is on time for each due time inside a span", () => {
    const outcomes = replay(
      WEEKDAYS_AT_8,
      DEFAULT_LATE,
      daysOf([0, 1, 2]),
      at(0, 0),
      at(3, 0),
      ZONE,
    )
    expect(outcomes).toEqual([
      { _tag: "OnTime", dueAt: at(0, 8) },
      { _tag: "OnTime", dueAt: at(1, 8) },
      { _tag: "OnTime", dueAt: at(2, 8) },
    ])
  })

  it("runs when Daive opened, after it was not running or the machine slept", () => {
    const presence: ReadonlyArray<Span> = [
      { from: at(0, 7.75), to: at(0, 18.5), after: null },
      { from: at(1, 8, 52), to: at(1, 18.5), after: "off" },
      { from: at(2, 9, 10), to: at(2, 18.5), after: "asleep" },
    ]
    const outcomes = replay(WEEKDAYS_AT_8, DEFAULT_LATE, presence, at(0, 0), at(3, 0), ZONE)
    expect(outcomes).toEqual([
      { _tag: "OnTime", dueAt: at(0, 8) },
      { _tag: "Late", dueAt: at(1, 8), ranAt: at(1, 8, 52), why: "off", standsFor: 0 },
      { _tag: "Late", dueAt: at(2, 8), ranAt: at(2, 9, 10), why: "asleep", standsFor: 0 },
    ])
  })

  it("says « Ran 5 of 5: 3 at 08:00, 2 when Daive opened » on the seed's week", () => {
    const presence: ReadonlyArray<Span> = [
      { from: at(0, 7.75), to: at(0, 18.5), after: null },
      { from: at(1, 8, 52), to: at(1, 18.5), after: "off" },
      { from: at(2, 7.75), to: at(2, 18.5), after: "asleep" },
      { from: at(3, 9, 10), to: at(3, 18.5), after: "asleep" },
      { from: at(4, 7.75), to: at(4, 18.5), after: "asleep" },
    ]
    const summary = summaryOf(
      replay(WEEKDAYS_AT_8, DEFAULT_LATE, presence, at(0, 0), at(7, 0), ZONE),
      ZONE,
    )
    expect(summary).toEqual({ of: 5, ran: 5, onTime: 3, late: 2, missed: 0, onTimeAt: "08:00" })
  })

  it("misses a due time beyond its `within`", () => {
    const presence: ReadonlyArray<Span> = [
      { from: at(0, 7.75), to: at(0, 18.5), after: null },
      { from: at(1, 21, 10), to: at(1, 23), after: "off" },
    ]
    const outcomes = replay(
      WEEKDAYS_AT_8,
      { run: "once", within: 720 },
      presence,
      at(0, 0),
      at(2, 0),
      ZONE,
    )
    expect(outcomes).toEqual([
      { _tag: "OnTime", dueAt: at(0, 8) },
      { _tag: "Missed", dueAt: at(1, 8), why: "off" },
    ])
    const within: ReadonlyArray<Span> = [
      { from: at(0, 7.75), to: at(0, 18.5), after: null },
      { from: at(1, 19, 59), to: at(1, 23), after: "off" },
    ]
    expect(replay(WEEKDAYS_AT_8, DEFAULT_LATE, within, at(0, 0), at(2, 0), ZONE)[1]?._tag).toBe(
      "Late",
    )
  })

  it("skips what is late under `skip`, and keeps what is within the grace", () => {
    const presence: ReadonlyArray<Span> = [
      { from: at(0, 7.75), to: at(0, 18.5), after: null },
      { from: at(1, 8, 52), to: at(1, 18.5), after: "asleep" },
      { from: at(2, 8, 1), to: at(2, 18.5), after: "asleep" },
    ]
    const outcomes = replay(
      WEEKDAYS_AT_8,
      { run: "skip", within: null },
      presence,
      at(0, 0),
      at(3, 0),
      ZONE,
    )
    expect(outcomes).toEqual([
      { _tag: "OnTime", dueAt: at(0, 8) },
      { _tag: "Missed", dueAt: at(1, 8), why: "asleep" },
      { _tag: "OnTime", dueAt: at(2, 8) },
    ])
  })

  it("runs once for ten days off, which stands for the others, missed", () => {
    const presence: ReadonlyArray<Span> = [
      { from: at(0, 7.75), to: at(0, 18.5), after: null },
      { from: at(10, 8, 30), to: at(10, 18.5), after: "off" },
    ]
    const outcomes = replay(
      EVERY_DAY_AT_8,
      { run: "once", within: null },
      presence,
      at(0, 0),
      at(11, 0),
      ZONE,
    )
    expect(outcomes[0]).toEqual({ _tag: "OnTime", dueAt: at(0, 8) })
    const missed = outcomes.filter((one) => one._tag === "Missed")
    expect(missed).toHaveLength(9)
    expect(missed.every((one) => one._tag === "Missed" && one.why === "off")).toBe(true)
    expect(outcomes.at(-1)).toEqual({
      _tag: "Late",
      dueAt: at(10, 8),
      ranAt: at(10, 8, 30),
      why: "off",
      standsFor: 9,
    })
    expect(summaryOf(outcomes, ZONE)).toMatchObject({ of: 11, ran: 2, missed: 9 })
  })

  it("tells `off` from `asleep` by what came before the span", () => {
    const off = replay(
      WEEKDAYS_AT_8,
      DEFAULT_LATE,
      [
        { from: at(0, 7), to: at(0, 9), after: null },
        { from: at(1, 9), to: at(1, 10), after: "off" },
      ],
      at(0, 0),
      at(2, 0),
      ZONE,
    )
    const asleep = replay(
      WEEKDAYS_AT_8,
      DEFAULT_LATE,
      [
        { from: at(0, 7), to: at(0, 9), after: null },
        { from: at(1, 9), to: at(1, 10), after: "asleep" },
      ],
      at(0, 0),
      at(2, 0),
      ZONE,
    )
    expect(off[1]).toMatchObject({ _tag: "Late", why: "off" })
    expect(asleep[1]).toMatchObject({ _tag: "Late", why: "asleep" })
  })

  it("knows nothing before the first span, and nothing after the last", () => {
    const outcomes = replay(
      WEEKDAYS_AT_8,
      DEFAULT_LATE,
      [{ from: at(2, 7), to: at(2, 18), after: null }],
      at(0, 0),
      at(4, 0),
      ZONE,
    )
    expect(outcomes).toEqual([
      { _tag: "Unknown", dueAt: at(0, 8) },
      { _tag: "Unknown", dueAt: at(1, 8) },
      { _tag: "OnTime", dueAt: at(2, 8) },
    ])
    expect(replay(WEEKDAYS_AT_8, DEFAULT_LATE, [], at(0, 0), at(1, 0), ZONE)).toEqual([
      { _tag: "Unknown", dueAt: at(0, 8) },
    ])
  })
})

describe("usualAt", () => {
  it("counts the days of the same sort when Daive was running at that time", () => {
    // Two weeks of weekdays from 07:45; on four of them it started at 09:00.
    const days = [0, 1, 2, 3, 4, 7, 8, 9, 10, 11]
    const late = new Set([1, 3, 8, 10])
    const presence: ReadonlyArray<Span> = days.map((day, index) => ({
      from: late.has(day) ? at(day, 9) : at(day, 7.75),
      to: at(day, 18.5),
      after: index === 0 ? null : "asleep",
    }))
    const now = at(14, 6)
    expect(usualAt(at(14, 8), presence, now, ZONE)).toEqual({ on: 6, of: 10 })
    // A weekend time: Daive never ran on a weekend.
    expect(usualAt(at(19, 8), presence, now, ZONE)).toEqual({ on: 0, of: 4 })
    expect(usualAt(at(14, 8), [], now, ZONE)).toBeNull()
  })
})

describe("wallOf", () => {
  it("reads the wall time and the weekend of an instant in a zone", () => {
    expect(wallOf(at(5, 8), ZONE)).toEqual({ time: "08:00", weekend: true })
    expect(wallOf(at(0, 8), "Europe/Paris")).toEqual({ time: "09:00", weekend: false })
    expect(wallOf(at(0, 8), "Nowhere/Else")).toBeNull()
  })
})
