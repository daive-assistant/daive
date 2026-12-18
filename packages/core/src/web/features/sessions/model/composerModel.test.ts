import { describe, expect, it } from "vitest"
import {
  canInsert,
  currentComposerOf,
  INSERT_WITHIN_MS,
  insertAt,
  pageSessionOf,
} from "./composerModel.ts"

describe("insertAt", () => {
  it("writes into an empty field without spaces", () => {
    expect(insertAt("", null, "ENG-7")).toEqual({ text: "ENG-7", caret: 5 })
  })

  it("puts the text at the caret, a space each side when missing", () => {
    expect(insertAt("Fix  now", { start: 4, end: 4 }, "ENG-7")).toEqual({
      text: "Fix ENG-7 now",
      caret: 9,
    })
    expect(insertAt("Fixnow", { start: 3, end: 3 }, "ENG-7")).toEqual({
      text: "Fix ENG-7 now",
      caret: 10,
    })
  })

  it("writes at the start and at the end", () => {
    expect(insertAt("now", { start: 0, end: 0 }, "ENG-7")).toEqual({
      text: "ENG-7 now",
      caret: 6,
    })
    expect(insertAt("Fix", { start: 3, end: 3 }, "ENG-7")).toEqual({
      text: "Fix ENG-7",
      caret: 9,
    })
    // Without a caret known, at the end.
    expect(insertAt("Fix", null, "ENG-7").text).toBe("Fix ENG-7")
  })

  it("replaces a selection", () => {
    expect(insertAt("Fix this now", { start: 4, end: 8 }, "ENG-7")).toEqual({
      text: "Fix ENG-7 now",
      caret: 9,
    })
  })

  it("keeps a caret beyond the text inside it", () => {
    expect(insertAt("Fix", { start: 40, end: 50 }, "ENG-7").text).toBe("Fix ENG-7")
  })
})

describe("canInsert", () => {
  it("takes a composer on the page, or one that left it less than two minutes ago", () => {
    expect(canInsert({ mounted: 1, leftAt: null }, 0)).toBe(true)
    expect(canInsert({ mounted: 0, leftAt: 1000 }, 1000 + INSERT_WITHIN_MS - 1)).toBe(true)
    expect(canInsert({ mounted: 0, leftAt: 1000 }, 1000 + INSERT_WITHIN_MS)).toBe(false)
  })

  it("refuses a session whose composer was never shown", () => {
    expect(canInsert(undefined, 0)).toBe(false)
    expect(canInsert({ mounted: 0, leftAt: null }, 0)).toBe(false)
  })
})

describe("the current composer", () => {
  const on = { mounted: 1, leftAt: null }
  const gone = { mounted: 0, leftAt: 5 }

  it("is the one focused last while it is on the page", () => {
    expect(currentComposerOf("s2", () => on, "/sessions/s1")).toBe("s2")
  })

  it("is the page's session otherwise, else none", () => {
    expect(currentComposerOf("s2", () => gone, "/sessions/s1")).toBe("s1")
    expect(currentComposerOf(null, () => undefined, "/sessions/s1/changes")).toBe("s1")
    expect(currentComposerOf("s2", () => gone, "/runs/r1")).toBeNull()
  })

  it("reads the page's session from its route", () => {
    expect(pageSessionOf("/sessions/a%20b")).toBe("a b")
    expect(pageSessionOf("/sessions")).toBeNull()
    expect(pageSessionOf("/sessions/%E0")).toBeNull()
  })
})
