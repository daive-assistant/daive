import { describe, expect, it } from "vitest"
import type { Beside } from "../../shared/index.ts"
import { startsWhenShown, stoppedWhileLooking } from "./beside.ts"

const idle: Beside = { _tag: "Stopped", at: 1_000, idle: true }
const byHand: Beside = { _tag: "Stopped", at: 1_000, idle: false }

describe("stoppedWhileLooking", () => {
  it("is a stop by hand or a crash after it was ready", () => {
    expect(stoppedWhileLooking("Ready", byHand)).toBe(true)
  })

  it("is never a stop for idleness, even after it was ready", () => {
    expect(stoppedWhileLooking("Ready", idle)).toBe(false)
  })

  it("is nothing when it was not ready", () => {
    expect(stoppedWhileLooking("Starting", byHand)).toBe(false)
    expect(stoppedWhileLooking(null, byHand)).toBe(false)
  })
})

describe("startsWhenShown", () => {
  it("starts again when I come back to the page after it stopped for idleness", () => {
    // The meeting: the tab hidden, the frames unmounted, then the idle stop seen from a ready one.
    const stoppedHere = stoppedWhileLooking("Ready", idle)
    expect(startsWhenShown(idle, stoppedHere, false)).toBe(false)
    expect(startsWhenShown(idle, stoppedHere, true)).toBe(true)
  })

  it("never starts again what stopped under my eyes", () => {
    expect(startsWhenShown(byHand, stoppedWhileLooking("Ready", byHand), true)).toBe(false)
  })

  it("starts nothing that is not stopped", () => {
    expect(startsWhenShown(null, false, true)).toBe(false)
    expect(startsWhenShown({ _tag: "Starting", since: 1_000 }, false, true)).toBe(false)
  })
})
