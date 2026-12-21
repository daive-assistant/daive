import { Annotation, BlockAnchor, literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { notesByBlock, planVerdictOf } from "./planModel.ts"

const note = (id: string) =>
  new Annotation({
    id,
    anchor: new BlockAnchor({ request: "req", quote: "1. Read.", before: null, after: null }),
    body: "Why?",
    suggestion: null,
    createdAt: 1,
    updatedAt: 1,
  })

describe("notesByBlock", () => {
  it("draws a note under its block now, and one whose block is gone after the plan", () => {
    const here = {
      note: note("note-here-1"),
      place: { _tag: "Here", start: 2, end: 2, near: false },
    } as const
    const moved = {
      note: note("note-moved-1"),
      place: { _tag: "Changed", start: 2, end: 2, now: ["2. Other."] },
    } as const
    const gone = { note: note("note-gone-01"), place: { _tag: "Gone" } } as const
    const { byBlock, gone: left } = notesByBlock([here, moved, gone])
    expect(byBlock.get(1)).toEqual([here, moved])
    expect(left).toEqual([gone])
  })
})

describe("planVerdictOf", () => {
  it("tells each place of a block in the next plan", () => {
    expect(planVerdictOf({ _tag: "Here", start: 1, end: 1, near: false })).toBe("untouched")
    expect(planVerdictOf({ _tag: "Here", start: 1, end: 1, near: true })).toBe("changedAround")
    expect(planVerdictOf({ _tag: "Changed", start: 1, end: 1, now: [] })).toBe("changed")
    expect(planVerdictOf({ _tag: "Gone" })).toBe("removed")
    expect(planVerdictOf({ _tag: "Unread", reason: literal("x") })).toBe("removed")
  })
})
