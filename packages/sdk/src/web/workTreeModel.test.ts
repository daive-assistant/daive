import { describe, expect, it } from "vitest"
import { childrenIn, openAtFirst, sameIds, treeOf, typeaheadIn } from "./workTreeModel.ts"

const node = (id: string, parent: string | null, startedAt = 0) => ({ id, parent, startedAt })

/** The shape as lines: `parent > children`, the roots under `-`. */
const lines = (nodes: ReadonlyArray<ReturnType<typeof node>>) =>
  [...treeOf(nodes)].map(([parent, ids]) => `${parent ?? "-"} > ${ids.join(" ")}`).sort()

describe("the shape of a tree of work", () => {
  it("hangs each node under its parent, siblings in the order they started", () => {
    expect(
      lines([
        node("run", null, 1),
        node("b", "run", 5),
        node("a", "run", 2),
        node("a1", "a", 3),
        node("c", "run", 5),
      ]),
    ).toEqual(["- > run", "a > a1", "run > a b c"])
  })

  it("puts a node whose parent is missing at the root", () => {
    expect(lines([node("a", "gone", 1), node("b", null, 2)])).toEqual(["- > a b"])
  })

  it("breaks a loop where it was met first, each node there once", () => {
    expect(lines([node("a", "b"), node("b", "a"), node("c", "c")])).toEqual(["- > a c", "a > b"])
    // A node hanging under a loop stays under it.
    expect(lines([node("x", "a"), node("a", "b"), node("b", "a")])).toEqual(["- > a", "a > x b"])
  })

  it("gives the same empty list for a leaf, and tells equal lists of ids", () => {
    const shape = treeOf([node("a", null)])
    expect(childrenIn(shape, "a")).toBe(childrenIn(shape, "b"))
    expect(sameIds(["a", "b"], ["a", "b"])).toBe(true)
    expect(sameIds(["a", "b"], ["b", "a"])).toBe(false)
    expect(sameIds(["a"], ["a", "b"])).toBe(false)
  })
})

describe("the levels open at first", () => {
  it("shows `open` levels, the deeper ones folded", () => {
    expect([1, 2, 3].map((level) => openAtFirst(level, 2))).toEqual([true, false, false])
    expect(openAtFirst(1, 1)).toBe(false)
  })
})

describe("finding a row by its first letters", () => {
  const names = ["Run the tests", "Review", "Fix the pipeline", "release"]

  it("goes to the next row that starts with a letter, around, case aside", () => {
    expect(typeaheadIn(names, 0, "r")).toBe(1)
    expect(typeaheadIn(names, 1, "r")).toBe(3)
    expect(typeaheadIn(names, 3, "r")).toBe(0)
    expect(typeaheadIn(names, 0, "f")).toBe(2)
  })

  it("reads several letters as one prefix, from the row it is on", () => {
    expect(typeaheadIn(names, 1, "re")).toBe(1)
    expect(typeaheadIn(names, 1, "rel")).toBe(3)
    expect(typeaheadIn(names, 0, "rr")).toBe(1)
  })

  it("finds nothing for nothing", () => {
    expect(typeaheadIn(names, 0, "z")).toBeNull()
    expect(typeaheadIn([], 0, "r")).toBeNull()
    expect(typeaheadIn(names, 0, "")).toBeNull()
  })
})
