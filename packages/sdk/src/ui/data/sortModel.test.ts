import { describe, expect, it } from "vitest"
import { keptOrder, movedDown, movedTo, movedUp, neighboursOf } from "./sortModel.ts"

const ids = ["a", "b", "c", "d"] as const

describe("movedTo", () => {
  it("puts one row at a place of the result", () => {
    expect(movedTo(ids, ["b"], 0)).toEqual(["b", "a", "c", "d"])
    expect(movedTo(ids, ["b"], 3)).toEqual(["a", "c", "d", "b"])
    expect(movedTo(ids, ["a"], 2)).toEqual(["b", "c", "a", "d"])
  })

  it("gathers a selection in its order, wherever its rows were", () => {
    expect(movedTo(ids, ["d", "b"], 0)).toEqual(["b", "d", "a", "c"])
    expect(movedTo(ids, ["a", "c"], 2)).toEqual(["b", "d", "a", "c"])
  })

  it("clamps the place to the list", () => {
    expect(movedTo(ids, ["c"], -4)).toEqual(["c", "a", "b", "d"])
    expect(movedTo(ids, ["a"], 99)).toEqual(["b", "c", "d", "a"])
  })

  it("gives the same array when nothing moves, and ignores rows it does not hold", () => {
    expect(movedTo(ids, ["b"], 1)).toBe(ids)
    expect(movedTo(ids, ["z"], 0)).toBe(ids)
    expect(movedTo(ids, ["z", "d"], 0)).toEqual(["d", "a", "b", "c"])
  })
})

describe("movedUp and movedDown", () => {
  it("move one row a place", () => {
    expect(movedUp(ids, ["c"])).toEqual(["a", "c", "b", "d"])
    expect(movedDown(ids, ["b"])).toEqual(["a", "c", "b", "d"])
  })

  it("stay at the edges", () => {
    expect(movedUp(ids, ["a"])).toBe(ids)
    expect(movedDown(ids, ["d"])).toBe(ids)
  })

  it("move a selection together, in its order", () => {
    expect(movedUp(ids, ["b", "d"])).toEqual(["b", "d", "a", "c"])
    expect(movedDown(ids, ["a", "c"])).toEqual(["b", "d", "a", "c"])
    expect(movedDown(ids, ["b", "c"])).toEqual(["a", "d", "b", "c"])
  })
})

describe("neighboursOf", () => {
  it("tells the place and the rows around the moved ones", () => {
    expect(neighboursOf(["b", "a", "c", "d"], ["b"])).toEqual({
      index: 0,
      before: null,
      after: "a",
    })
    expect(neighboursOf(["a", "c", "b", "d"], ["c", "b"])).toEqual({
      index: 1,
      before: "a",
      after: "d",
    })
    expect(neighboursOf(["a", "b", "c", "d"], ["d"])).toEqual({
      index: 3,
      before: "c",
      after: null,
    })
  })

  it("says -1 when none is there", () => {
    expect(neighboursOf(ids, ["z"])).toEqual({ index: -1, before: null, after: null })
  })
})

describe("keptOrder", () => {
  it("is the server's order when nothing is lifted", () => {
    const next = ["d", "c", "b", "a"]
    expect(keptOrder(ids, next, [])).toBe(next)
  })

  it("keeps the lifted rows after the row they followed", () => {
    // Shown: b moved to the top; the server still says a, b, c, d.
    expect(keptOrder(["b", "a", "c", "d"], ids, ["b"])).toEqual(["b", "a", "c", "d"])
    // Shown: a after c; the server's order has changed around them meanwhile.
    expect(keptOrder(["b", "c", "a", "d"], ["d", "c", "b", "a"], ["a"])).toEqual([
      "d",
      "c",
      "a",
      "b",
    ])
  })

  it("follows the server when it already agrees", () => {
    const next = ["b", "a", "c", "d"]
    expect(keptOrder(["b", "a", "c", "d"], next, ["b"])).toBe(next)
  })

  it("drops rows that left and keeps new ones", () => {
    expect(keptOrder(["c", "a", "b", "d"], ["a", "b", "d", "e"], ["c"])).toEqual([
      "a",
      "b",
      "d",
      "e",
    ])
    expect(keptOrder(["a", "c", "b", "d"], ["b", "c", "e"], ["c"])).toEqual(["c", "b", "e"])
  })

  it("puts the block at the top when no row it followed is left", () => {
    expect(keptOrder(["a", "d", "b", "c"], ["b", "c", "d"], ["d"])).toEqual(["d", "b", "c"])
  })
})
