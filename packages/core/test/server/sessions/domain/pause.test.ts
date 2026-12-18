import { QuotaWindow, type TurnPause } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import {
  afterRefusal,
  dueToResume,
  fullUntil,
  resetTimeOf,
  samePause,
} from "../../../../src/server/sessions/domain/pause.ts"

const NOW = 1_800_000_000_000
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const window = (
  utilization: number,
  resetsAt: number | null,
  kind: "session" | "week" | "model" = "session",
) => new QuotaWindow({ kind, model: kind === "model" ? "Opus" : null, utilization, resetsAt })

const refusal = (resetsAt: number | null) => ({
  window: "session" as const,
  model: null,
  resetsAt,
})

const pause = (patch: Partial<TurnPause> = {}): TurnPause => ({
  window: "session",
  model: null,
  since: NOW - HOUR,
  until: NOW + HOUR,
  refusals: 1,
  ...patch,
})

describe("resetTimeOf", () => {
  it("reads seconds and milliseconds", () => {
    expect(resetTimeOf(1_800_000_000)).toBe(1_800_000_000_000)
    expect(resetTimeOf(1_800_000_000_000)).toBe(1_800_000_000_000)
  })

  it("tells nothing for what is no time", () => {
    expect(resetTimeOf(undefined)).toBeNull()
    expect(resetTimeOf(0)).toBeNull()
    expect(resetTimeOf(-5)).toBeNull()
    expect(resetTimeOf(Number.NaN)).toBeNull()
    expect(resetTimeOf(Number.POSITIVE_INFINITY)).toBeNull()
  })
})

describe("fullUntil", () => {
  it("gives the latest reset among the windows at 100 % or more, still to come", () => {
    const windows = [
      window(100, NOW + HOUR),
      window(120, NOW + 3 * HOUR, "week"),
      window(99, NOW + 9 * HOUR, "model"),
      window(100, NOW - HOUR, "model"),
      window(100, null, "model"),
    ]
    expect(fullUntil(windows, NOW)).toBe(NOW + 3 * HOUR)
  })

  it("gives none when no window is full", () => {
    expect(fullUntil([], NOW)).toBeNull()
    expect(fullUntil([window(40, NOW + HOUR)], NOW)).toBeNull()
  })
})

describe("afterRefusal", () => {
  it("fails a first refusal that gives no time, from the event or the windows", () => {
    expect(afterRefusal(refusal(null), [window(60, NOW + HOUR)], null, NOW)).toEqual({
      _tag: "Fail",
      why: "unknownReset",
    })
  })

  it("does not believe a time that passed, nor one beyond 8 days", () => {
    expect(afterRefusal(refusal(NOW - 1), [], null, NOW)).toEqual({
      _tag: "Fail",
      why: "unknownReset",
    })
    expect(afterRefusal(refusal(NOW + 9 * DAY), [], null, NOW)).toEqual({
      _tag: "Fail",
      why: "unknownReset",
    })
  })

  it("pauses a first refusal on the event's time", () => {
    const outcome = afterRefusal(refusal(NOW + 2 * HOUR), [], null, NOW)
    expect(outcome).toEqual({
      _tag: "Pause",
      pause: { window: "session", model: null, since: NOW, until: NOW + 2 * HOUR, refusals: 1 },
    })
  })

  it("falls back on the latest full window when the event has no usable time", () => {
    const outcome = afterRefusal(
      refusal(NOW + 9 * DAY),
      [window(100, NOW + HOUR), window(100, NOW + 3 * HOUR, "week")],
      null,
      NOW,
    )
    expect(outcome).toMatchObject({ _tag: "Pause", pause: { until: NOW + 3 * HOUR, refusals: 1 } })
  })

  it("keeps the count of a refusal before the announced time (Try now, a background task)", () => {
    const previous = pause({ refusals: 2 })
    expect(afterRefusal(refusal(null), [], previous, NOW)).toEqual({
      _tag: "Pause",
      pause: { ...previous, until: previous.until },
    })
    expect(afterRefusal(refusal(NOW + 2 * HOUR), [], previous, NOW)).toEqual({
      _tag: "Pause",
      pause: { ...previous, until: NOW + 2 * HOUR },
    })
  })

  it("counts a refusal at or after the announced time, and waits again", () => {
    const previous = pause({ until: NOW })
    expect(afterRefusal(refusal(NOW + HOUR), [], previous, NOW)).toEqual({
      _tag: "Pause",
      pause: { ...previous, until: NOW + HOUR, refusals: 2 },
    })
    // No time to go on: asked again in five minutes.
    expect(afterRefusal(refusal(null), [], previous, NOW)).toEqual({
      _tag: "Pause",
      pause: { ...previous, until: NOW + 5 * MINUTE, refusals: 2 },
    })
  })

  it("fails after three tries in a row without progress", () => {
    const third = pause({ until: NOW - MINUTE, refusals: 3 })
    expect(afterRefusal(refusal(NOW + HOUR), [], third, NOW)).toEqual({
      _tag: "Fail",
      why: "stillRefused",
    })
    // Before the announced time, a third refusal is not a try.
    expect(afterRefusal(refusal(NOW + HOUR), [], pause({ refusals: 3 }), NOW)._tag).toBe("Pause")
  })
})

describe("dueToResume", () => {
  const entry = (id: string, mine: boolean, until: number, since = until) => ({
    id,
    mine,
    pause: pause({ until, since }),
  })

  it("keeps only the pauses past their time and the margin", () => {
    const paused = [
      entry("early", true, NOW - 30_000),
      entry("due", true, NOW - MINUTE),
      entry("late", true, NOW + MINUTE),
    ]
    expect(dueToResume(paused, NOW, MINUTE, 10)).toEqual(["due"])
  })

  it("puts mine first, then the oldest pause", () => {
    const paused = [
      entry("rule-old", false, NOW - 5 * HOUR, NOW - 6 * HOUR),
      entry("mine-new", true, NOW - 2 * HOUR, NOW - 3 * HOUR),
      entry("mine-old", true, NOW - 4 * HOUR, NOW - 5 * HOUR),
    ]
    expect(dueToResume(paused, NOW, 0, 10)).toEqual(["mine-old", "mine-new", "rule-old"])
  })

  it("takes at most `atMost` of two hundred pauses", () => {
    const paused = Array.from({ length: 200 }, (_, index) =>
      entry(`s${index}`, index % 2 === 0, NOW - HOUR, NOW - HOUR - index),
    )
    const chosen = dueToResume(paused, NOW, MINUTE, 3)
    expect(chosen).toHaveLength(3)
    // Mine, the oldest of them (the highest index).
    expect(chosen).toEqual(["s198", "s196", "s194"])
    expect(dueToResume(paused, NOW, MINUTE, 0)).toEqual([])
  })
})

describe("samePause", () => {
  it("tells the same wait from one that moved", () => {
    expect(samePause(pause(), pause())).toBe(true)
    expect(samePause(pause(), pause({ until: NOW + 2 * HOUR }))).toBe(false)
    expect(samePause(pause(), null)).toBe(false)
    expect(samePause(null, undefined)).toBe(false)
  })
})
