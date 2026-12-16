import { describe, expect, it } from "vitest"
import { shownCapOf } from "./shownCap.ts"

describe("shownCapOf", () => {
  it("says nothing when every row is shown", () => {
    expect(shownCapOf({ loaded: 12, total: 12 })).toEqual({ kind: "all", count: 12 })
  })

  it("says how many are shown of the source's total", () => {
    expect(shownCapOf({ loaded: 500, total: 812, cap: 500 })).toEqual({
      kind: "capped",
      shown: 500,
      total: 812,
    })
  })

  it("says the first rows are shown when the source gives no total and the cap is reached", () => {
    expect(shownCapOf({ loaded: 500, total: null, cap: 500 })).toEqual({
      kind: "atLeast",
      shown: 500,
    })
    expect(shownCapOf({ loaded: 40, total: null, cap: 500 })).toEqual({ kind: "all", count: 40 })
  })

  it("counts the rows a filter leaves among those read", () => {
    expect(shownCapOf({ loaded: 500, total: 812, matching: 3 })).toEqual({
      kind: "matches",
      count: 3,
      of: 500,
    })
  })
})
