import { describe, expect, it } from "vitest"
import { itemWords } from "./items.ts"

describe("an item in a few words", () => {
  it("is what names a record, else its value", () => {
    expect(itemWords({ id: "1", file: "a.ts", body: "No test\n covers it." })).toBe(
      "No test covers it.",
    )
    expect(itemWords("a.ts")).toBe("a.ts")
    expect(itemWords({ line: 4 })).toBe('{"line":4}')
    expect(itemWords(null)).toBeNull()
  })

  it("is cut when it is long", () => {
    expect(itemWords("a".repeat(200))).toHaveLength(120)
  })
})
