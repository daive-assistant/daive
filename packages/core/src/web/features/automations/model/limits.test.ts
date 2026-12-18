import { DEFAULT_AUTOMATIONS, DEFAULT_PREFERENCES } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  automationsPatch,
  invalidLimitsOf,
  limitsDirty,
  limitsOf,
  typedLimitsOf,
  wholeOf,
} from "./limits.ts"

describe("the limits of Settings › Automations", () => {
  it("patches the limits, the others kept", () => {
    expect(automationsPatch(DEFAULT_PREFERENCES, { paused: true })).toEqual({
      automations: { ...DEFAULT_AUTOMATIONS, paused: true },
    })
  })

  it("reads a whole number within its bounds", () => {
    expect(wholeOf(" 12 ", { min: 1, max: 100 })).toBe(12)
    expect(wholeOf("0", { min: 1, max: 100 })).toBeNull()
    expect(wholeOf("2.5", { min: 1, max: 5 })).toBeNull()
    expect(wholeOf("", { min: 1, max: 5 })).toBeNull()
  })

  it("reads the four caps together, or none while one is wrong", () => {
    const typed = typedLimitsOf(DEFAULT_AUTOMATIONS)
    expect(limitsDirty(typed, DEFAULT_AUTOMATIONS)).toBe(false)
    expect(limitsOf(typed)).toEqual({
      perRuleDay: 10,
      atOnce: 3,
      perRun: 20,
      depth: 3,
      quotaYieldAt: 80,
    })
    // The share left to my work reads from 50 to 100.
    expect(invalidLimitsOf({ ...typed, quotaYieldAt: "49" })).toEqual(["quotaYieldAt"])
    expect(invalidLimitsOf({ ...typed, quotaYieldAt: "100" })).toEqual([])
    const changed = { ...typed, atOnce: "5", depth: "6" }
    expect(limitsDirty(changed, DEFAULT_AUTOMATIONS)).toBe(true)
    expect(invalidLimitsOf(changed)).toEqual(["depth"])
    expect(limitsOf(changed)).toBeNull()
    expect(limitsOf({ ...changed, depth: "5" })).toEqual({
      perRuleDay: 10,
      atOnce: 5,
      perRun: 20,
      depth: 5,
      quotaYieldAt: 80,
    })
  })
})
