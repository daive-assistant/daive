import { describe, expect, it } from "vitest"
import {
  CADENCE,
  checked,
  dueAt,
  hinted,
  NEW_CLOCK,
} from "../../../src/server/radar/domain/cadence.ts"

describe("when a folder is read again", () => {
  it("reads a new folder at once, then every minute awake, every ten asleep", () => {
    expect(dueAt(NEW_CLOCK, true, false)).toBe(0)
    const clock = checked(1_000, false)
    expect(dueAt(clock, true, false)).toBe(1_000 + CADENCE.awake)
    expect(dueAt(clock, false, false)).toBe(1_000 + CADENCE.asleep)
    expect(dueAt(clock, true, true)).toBe(1_000 + CADENCE.slow)
  })

  it("reads it 3 s after a hint, at most once every 10 s", () => {
    const clock = hinted(checked(0, false), 20_000)
    expect(dueAt(clock, true, false)).toBe(23_000)
    expect(dueAt(hinted(checked(0, false), 1_000), true, false)).toBe(10_000)
  })

  it("never lets hints without end push it more than 10 s past the first", () => {
    let clock = checked(0, false)
    for (let at = 20_000; at <= 40_000; at += 2_000) clock = hinted(clock, at)
    expect(dueAt(clock, true, false)).toBe(30_000)
  })

  it("confirms a first finding 5 s later", () => {
    expect(dueAt(checked(1_000, true), true, false)).toBe(1_000 + CADENCE.confirm)
  })
})
