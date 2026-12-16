import { describe, expect, it } from "vitest"
import {
  isCountdownPaused,
  pauseCountdown,
  remainingAt,
  resumeCountdown,
  startCountdown,
} from "./countdown.ts"

describe("countdown", () => {
  it("runs down from its duration, never below zero", () => {
    const countdown = startCountdown(10_000, 1_000)
    expect(remainingAt(countdown, 1_000)).toBe(10_000)
    expect(remainingAt(countdown, 4_000)).toBe(7_000)
    expect(remainingAt(countdown, 50_000)).toBe(0)
  })

  it("stops while paused and resumes where it stopped", () => {
    const paused = pauseCountdown(startCountdown(10_000, 0), 3_000)
    expect(remainingAt(paused, 3_000)).toBe(7_000)
    // Time spent paused (hovered, focused, hidden tab) does not count.
    expect(remainingAt(paused, 60_000)).toBe(7_000)
    const resumed = resumeCountdown(paused, 60_000)
    expect(remainingAt(resumed, 62_000)).toBe(5_000)
  })

  it("ignores a pause while paused and a resume while running", () => {
    const paused = pauseCountdown(startCountdown(10_000, 0), 2_000)
    expect(pauseCountdown(paused, 9_000)).toBe(paused)
    const running = startCountdown(10_000, 0)
    expect(resumeCountdown(running, 5_000)).toBe(running)
  })

  it("pauses on hover, on focus and on a hidden tab", () => {
    const idle = { hovered: false, focused: false, hidden: false }
    expect(isCountdownPaused(idle)).toBe(false)
    expect(isCountdownPaused({ ...idle, hovered: true })).toBe(true)
    expect(isCountdownPaused({ ...idle, focused: true })).toBe(true)
    expect(isCountdownPaused({ ...idle, hidden: true })).toBe(true)
  })
})
