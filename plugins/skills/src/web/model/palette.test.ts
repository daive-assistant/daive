import { describe, expect, it } from "vitest"
import { asksToCreate } from "./palette.ts"

describe("asksToCreate", () => {
  it("finds the entries for making a skill by the start of their words", () => {
    expect(asksToCreate("new sk")).toBe(true)
    expect(asksToCreate("make")).toBe(true)
    expect(asksToCreate("Create")).toBe(true)
    expect(asksToCreate("stand")).toBe(false)
    expect(asksToCreate("  ")).toBe(false)
  })
})
