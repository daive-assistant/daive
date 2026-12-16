import { describe, expect, it } from "vitest"
import { selectAllState, toggleAll } from "./listSelection.ts"

const keys = ["a", "b", "c"]

describe("selectAllState", () => {
  it("is empty when no row shown is selected", () => {
    expect(selectAllState(new Set(), keys)).toBe(false)
    expect(selectAllState(new Set(["hidden"]), keys)).toBe(false)
  })

  it("is partly ticked when some rows are selected", () => {
    expect(selectAllState(new Set(["b"]), keys)).toBe("indeterminate")
  })

  it("is ticked when every row shown is selected", () => {
    expect(selectAllState(new Set(["a", "b", "c"]), keys)).toBe(true)
  })

  it("is empty for a list with no row", () => {
    expect(selectAllState(new Set(["a"]), [])).toBe(false)
  })
})

describe("toggleAll", () => {
  it("selects every row shown from none", () => {
    expect([...toggleAll(new Set(), keys)]).toEqual(keys)
  })

  it("selects every row shown from some, and only those", () => {
    expect([...toggleAll(new Set(["b", "hidden"]), keys)]).toEqual(keys)
  })

  it("clears the selection when every row is selected", () => {
    expect(toggleAll(new Set(keys), keys).size).toBe(0)
  })
})
