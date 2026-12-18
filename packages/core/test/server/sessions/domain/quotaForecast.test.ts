import { type QuotaReading, QuotaWindow } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { forecastOf, slopeOf } from "../../../../src/server/sessions/domain/quotaForecast.ts"

const NOW = 1_800_000_000_000
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const RESET = NOW + 2 * HOUR

const reading = (
  minutesAgo: number,
  session: number,
  resetsAt: number | null = RESET,
  week: number | null = null,
): QuotaReading => ({
  readAt: NOW - minutesAgo * MINUTE,
  windows: [
    new QuotaWindow({ kind: "session", model: null, utilization: session, resetsAt }),
    ...(week === null
      ? []
      : [new QuotaWindow({ kind: "week", model: null, utilization: week, resetsAt: NOW + HOUR })]),
  ],
})

/** A steady pace: `perMinute` points a minute, ending at `at` percent now. */
const steady = (at: number, perMinute: number, minutes: ReadonlyArray<number>) =>
  minutes.map((ago) => reading(ago, at - perMinute * ago))

describe("slopeOf", () => {
  it("fits a line by least squares, and says nothing under two times", () => {
    expect(
      slopeOf([
        { t: 0, u: 1 },
        { t: 1, u: 3 },
        { t: 2, u: 5 },
      ]),
    ).toBeCloseTo(2)
    expect(slopeOf([{ t: 0, u: 1 }])).toBeNull()
    expect(
      slopeOf([
        { t: 1, u: 1 },
        { t: 1, u: 5 },
      ]),
    ).toBeNull()
  })
})

describe("forecastOf", () => {
  it("says when a steady pace fills the session before its reset", () => {
    // 70 % now, a point a minute: full in 30 minutes.
    const forecast = forecastOf(steady(70, 1, [20, 15, 10, 5, 0]), NOW)
    expect(forecast?.window).toBe("session")
    expect(forecast?.at).toBeCloseTo(NOW + 30 * MINUTE, -3)
    expect(forecast?.earliest).toBeCloseTo(NOW + 30 * MINUTE, -3)
    expect(forecast?.latest).toBeCloseTo(NOW + 30 * MINUTE, -3)
    expect(forecast?.resetsAt).toBe(RESET)
  })

  it("gives a range from the pace of 15 minutes and that of 30", () => {
    // Slow, then fast over the last 15 minutes.
    const readings = [reading(30, 40), reading(25, 41), reading(20, 42), reading(15, 43)]
    readings.push(reading(10, 48), reading(5, 53), reading(0, 58))
    const forecast = forecastOf(readings, NOW)
    expect(forecast).not.toBeNull()
    if (forecast === null) return
    expect(forecast.earliest).toBeLessThan(forecast.at)
    expect(forecast.latest).toBe(forecast.at)
    // The fast pace (a point a minute) fills in 42 minutes.
    expect(forecast.earliest).toBeCloseTo(NOW + 42 * MINUTE, -3)
  })

  it("needs three readings over ten minutes, younger than an hour", () => {
    expect(forecastOf(steady(70, 1, [5, 0]), NOW)).toBeNull()
    expect(forecastOf(steady(70, 1, [8, 4, 0]), NOW)).toBeNull()
    expect(forecastOf(steady(70, 1, [90, 80, 70, 65]), NOW)).toBeNull()
  })

  it("counts only the readings since the last reset", () => {
    const before = [reading(25, 90, NOW - MINUTE), reading(20, 95, NOW - MINUTE)]
    const after = [reading(10, 2), reading(5, 7), reading(0, 12)]
    const forecast = forecastOf([...before, ...after], NOW)
    // Ten minutes of the new window: enough, at a point a minute, 88 minutes left.
    expect(forecast?.at).toBeCloseTo(NOW + 88 * MINUTE, -3)
    expect(forecastOf([...before, reading(5, 7), reading(0, 12)], NOW)).toBeNull()
  })

  it("says nothing of a slow pace, of a limit after the reset, of a window without a reset", () => {
    expect(forecastOf(steady(70, 0.05, [20, 10, 0]), NOW)).toBeNull()
    // Two hours to the reset, a point every three minutes from 10 %: full long after it.
    expect(forecastOf(steady(10, 1 / 3, [20, 10, 0]), NOW)).toBeNull()
    expect(
      forecastOf(
        [20, 10, 0].map((ago) => reading(ago, 70 - ago, null)),
        NOW,
      ),
    ).toBeNull()
    // Already full: the limit is reached, not foreseen.
    expect(forecastOf(steady(100, 1, [20, 10, 0]), NOW)).toBeNull()
  })

  it("names the window that fills first", () => {
    // The session fills in 30 minutes; the week, at 2 points a minute from 90 %, in 5.
    const readings = [20, 10, 0].map((ago) => reading(ago, 70 - ago, RESET, 90 - 2 * ago))
    expect(forecastOf(readings, NOW)?.window).toBe("week")
  })
})
