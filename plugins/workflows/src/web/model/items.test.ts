import { describe, expect, it } from "vitest"
import { itemKeyOf, itemWords, stepOfKey } from "./items.ts"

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

describe("a step under an each", () => {
  it("is found from its keys", () => {
    expect(stepOfKey("green[2].fix")).toBe("fix")
    expect(stepOfKey("green[2]")).toBe("green")
    expect(stepOfKey("review")).toBe("review")
  })

  it("opens on the item that needs me, else on its first", () => {
    const heads = new Map([
      ["each[0].ask", { state: "done" }],
      ["each[1].ask", { state: "working" }],
      ["each[2].ask", { state: "needsMe" }],
      ["each[3].tell", { state: "needsMe" }],
    ] as const)
    expect(itemKeyOf("ask", heads)).toBe("each[2].ask")
    expect(itemKeyOf("ask", new Map([["each[0].ask", { state: "done" }]] as const))).toBe(
      "each[0].ask",
    )
    expect(itemKeyOf("ask", null)).toBeNull()
  })
})
