import { describe, expect, it } from "vitest"
import { RECENT_MAX, type Recent, readRecents, searchNotes, withRecent } from "./recent.ts"

const recent = (id: string): Recent => ({
  id,
  label: id,
  detail: null,
  meta: null,
  href: `/${id}`,
})

describe("palette recents", () => {
  it("reads what the browser kept, and nothing from what Daive did not write", () => {
    expect(readRecents(null)).toEqual([])
    expect(readRecents("not json")).toEqual([])
    expect(readRecents('{"id":"a"}')).toEqual([])
    expect(readRecents(JSON.stringify([recent("a"), { id: 1 }]))).toEqual([recent("a")])
  })

  it("puts what I opened first, once, and keeps the last eight", () => {
    const many = Array.from({ length: RECENT_MAX }, (_, index) => recent(`r${index}`))
    const next = withRecent(many, recent("r3"))
    expect(next.map((one) => one.id)).toEqual(["r3", "r0", "r1", "r2", "r4", "r5", "r6", "r7"])
    expect(withRecent(many, recent("new"))).toHaveLength(RECENT_MAX)
    expect(withRecent(many, recent("new"))[0]?.id).toBe("new")
  })
})

describe("palette footer notes", () => {
  it("names the groups still searched and those that did not answer, once each", () => {
    expect(searchNotes([{ heading: "Pages", state: "ready" }])).toBeNull()
    expect(
      searchNotes([
        { heading: "Merge requests", state: "loading" },
        { heading: "Issues", state: "failed" },
        { heading: "Merge requests", state: "loading" },
      ]),
    ).toEqual({ searching: ["Merge requests"], failed: ["Issues"] })
  })
})
