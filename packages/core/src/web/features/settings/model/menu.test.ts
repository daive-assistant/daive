import { describe, expect, it } from "vitest"
import { matchesMenuFilter } from "./menu.ts"

describe("matchesMenuFilter", () => {
  it("keeps every entry while the filter is blank", () => {
    expect(matchesMenuFilter("", "Interface")).toBe(true)
    expect(matchesMenuFilter("   ", "Interface")).toBe(true)
  })
  it("keeps an entry that holds every word, whatever the case", () => {
    expect(matchesMenuFilter("claude", "Claude Code")).toBe(true)
    expect(matchesMenuFilter("code CLA", "Claude Code")).toBe(true)
    expect(matchesMenuFilter("claude git", "Claude Code")).toBe(false)
  })
})
