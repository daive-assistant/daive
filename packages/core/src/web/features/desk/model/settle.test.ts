import { describe, expect, it } from "vitest"
import { settle } from "./settle.ts"

describe("settle", () => {
  it("shows the server's order when no line is open", () => {
    expect(settle(["a", "b"], ["c", "a", "b"], null)).toEqual({ order: ["c", "a", "b"], above: 0 })
  })

  it("never moves the line open down: a new line above it waits, counted", () => {
    const settled = settle(["a", "b", "c"], ["x", "a", "b", "y", "c"], "b")
    expect(settled).toEqual({ order: ["a", "b", "y", "c"], above: 1 })
    expect(settled.order.length + settled.above).toBe(5)
  })

  it("keeps the lines above in their order, less those gone, the rest after the server's", () => {
    // `c` now ranks first, `a` is gone: `b` stays on top, `c` comes after it.
    expect(settle(["a", "b", "c", "d"], ["c", "b", "d"], "b")).toEqual({
      order: ["b", "c", "d"],
      above: 0,
    })
  })

  it("keeps the line open in its place once it no longer waits", () => {
    const settled = settle(["a", "b", "c"], ["a", "c", "n"], "b")
    expect(settled).toEqual({ order: ["a", "b", "c", "n"], above: 0 })
    expect(settled.order.length + settled.above).toBe(3 + 1)
  })

  it("holds back a new line that ranks above a line open that is gone", () => {
    expect(settle(["a", "b", "c"], ["a", "n", "c"], "b")).toEqual({
      order: ["a", "b", "c"],
      above: 1,
    })
  })

  it("takes the server's order again when the line open is not shown", () => {
    expect(settle(["a"], ["b", "a"], "z")).toEqual({ order: ["b", "a"], above: 0 })
  })
})
