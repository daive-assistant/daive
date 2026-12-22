import { describe, expect, it } from "@effect/vitest"
import type { Step, WorkflowDocument } from "../../shared/document.ts"
import { locate } from "./edit.ts"
import { AFTER, exitAfter, insertAtExit, moveToExit, NEXT, partsShown, START } from "./exits.ts"

const ask = (id: string): Step => ({ id, kind: "ask", question: `${id}?` })

const DOCUMENT: WorkflowDocument = {
  version: 1,
  label: "",
  steps: [
    ask("a"),
    { id: "which", kind: "if", cases: [{ when: "a.ok", steps: [ask("b")] }] },
    ask("c"),
  ],
}

const at = (document: WorkflowDocument, id: string) => {
  const found = locate(document, id)
  return found === null ? null : [found.slot.block, found.slot.part, found.index]
}

describe("the exits of the cards", () => {
  it("names each part of a block, Otherwise included while it is still empty", () => {
    const [, which] = DOCUMENT.steps
    if (which?.kind !== "if") throw new Error("not an if")
    expect(partsShown(which)).toEqual([
      { id: "part0", label: { literal: "a.ok" } },
      { id: "part1", label: { key: "workflows.step.otherwise" } },
    ])
  })

  it("puts a step where its exit leads: first, after, or in a part of a block", () => {
    const put = (source: string, exit: string) =>
      at(insertAtExit(DOCUMENT, { source, exit }, ask("new")), "new")
    expect(put(START, NEXT)).toEqual([null, 0, 0])
    expect(put("a", NEXT)).toEqual([null, 0, 1])
    expect(put("which", AFTER)).toEqual([null, 0, 2])
    expect(put("which", "part0")).toEqual(["which", 0, 0])
    expect(put("b", NEXT)).toEqual(["which", 0, 1])
    // Otherwise is made by the first step put there; no other part is.
    expect(put("which", "part1")).toEqual(["which", 1, 0])
    expect(put("which", "part7")).toBeNull()
  })

  it("moves a step to an exit, and never loses it", () => {
    const moved = moveToExit(DOCUMENT, "c", { source: "which", exit: "part1" })
    expect(at(moved, "c")).toEqual(["which", 1, 0])
    expect(moved.steps).toHaveLength(2)
    // Onto its own exit, or that of a step it holds: nowhere to go.
    expect(moveToExit(DOCUMENT, "which", { source: "b", exit: NEXT })).toBe(DOCUMENT)
    expect(moveToExit(DOCUMENT, "which", { source: "which", exit: "part0" })).toBe(DOCUMENT)
    expect(moveToExit(DOCUMENT, "c", { source: "which", exit: "part7" })).toBe(DOCUMENT)
    expect(moveToExit(DOCUMENT, "gone", { source: START, exit: NEXT })).toBe(DOCUMENT)
  })

  it("adds after the card picked, else at the end", () => {
    expect(exitAfter(DOCUMENT, "which")).toEqual({ source: "which", exit: AFTER })
    expect(exitAfter(DOCUMENT, "b")).toEqual({ source: "b", exit: NEXT })
    expect(exitAfter(DOCUMENT, START)).toEqual({ source: START, exit: NEXT })
    expect(exitAfter(DOCUMENT, null)).toEqual({ source: "c", exit: NEXT })
    expect(exitAfter({ ...DOCUMENT, steps: [] }, null)).toEqual({ source: START, exit: NEXT })
  })
})
