import { describe, expect, it } from "@effect/vitest"
import type { Step, WorkflowDocument } from "../../shared/document.ts"
import {
  insertOnLine,
  keyOfStep,
  nearestCard,
  recapOf,
  slotOfPlaceholder,
  watchesUnfollowed,
} from "./bench.ts"
import { locate } from "./edit.ts"
import { graphOf, START } from "./graph.ts"

const ask = (id: string): Step => ({ id, kind: "ask", question: `${id}?` })

const DOCUMENT: WorkflowDocument = {
  version: 1,
  label: "",
  steps: [
    ask("a"),
    { id: "green", kind: "repeat", until: "x", upTo: 3, steps: [ask("b")] },
    { id: "empty", kind: "each", of: "{{ input.list }}", steps: [] },
    ask("c"),
  ],
}

describe("the bench's canvas", () => {
  it("says beforehand that a wait on a state cannot watch a target its kind does not read", () => {
    const until: Step = { id: "ci", kind: "wait", until: "target.pipeline:success", upTo: "1 hour" }
    const time: Step = { id: "later", kind: "wait", for: "10 minutes" }
    expect(watchesUnfollowed(until, false)).toBe(true)
    expect(watchesUnfollowed(until, true)).toBe(false)
    expect(watchesUnfollowed(until, null)).toBe(false)
    expect(watchesUnfollowed(time, false)).toBe(false)
    expect(watchesUnfollowed(ask("a"), false)).toBe(false)
  })

  it("knows the part an empty block's card stands for", () => {
    expect(slotOfPlaceholder("empty$empty")).toEqual({ block: "empty", part: 0 })
    expect(slotOfPlaceholder("which$empty1")).toEqual({ block: "which", part: 1 })
    expect(slotOfPlaceholder("a")).toBeNull()
  })

  it("puts a card on a line just before where the line goes", () => {
    const graph = graphOf(DOCUMENT, null, {})
    for (const edge of graph.edges) {
      const next = insertOnLine(DOCUMENT, edge, ask("new"))
      const at = locate(next, "new")
      expect(at).not.toBeNull()
      const placeholder = slotOfPlaceholder(edge.target)
      if (placeholder !== null) expect(at?.slot).toEqual(placeholder)
      else {
        const target = locate(next, edge.target)
        expect(at?.slot).toEqual(target?.slot)
        expect((at?.index ?? 0) + 1).toBe(target?.index)
      }
    }
  })

  it("goes from card to card with the arrows", () => {
    const graph = graphOf(DOCUMENT, null, {})
    expect(nearestCard(graph.nodes, null, "right")).toBe(START)
    expect(nearestCard(graph.nodes, START, "right")).toBe("a")
    expect(nearestCard(graph.nodes, "a", "right")).toBe("b")
    expect(nearestCard(graph.nodes, "a", "left")).toBe(START)
    expect(nearestCard(graph.nodes, START, "left")).toBe(START)
  })

  it("says what a change runs again and what is kept", () => {
    const recap = recapOf(DOCUMENT, {
      a: { fate: "kept", why: "same" },
      b: { fate: "runs", why: "changed" },
      green: { fate: "runs", why: "changed" },
      empty: { fate: "runs", why: "after" },
      c: { fate: "runs", why: "after" },
    })
    expect(recap.changed?.id).toBe("green")
    expect(recap.after).toBe(2)
    expect(recap.kept?.id).toBe("a")
    expect(recap.filesStay).toBe(true)
    expect(recapOf(DOCUMENT, {}).filesStay).toBe(false)
  })

  it("names a step by its key in a try's journal", () => {
    expect(keyOfStep(DOCUMENT, "a")).toBe("a")
    expect(keyOfStep(DOCUMENT, "b")).toBe("green[1].b")
    expect(keyOfStep(DOCUMENT, "green")).toBe("green")
    expect(keyOfStep(DOCUMENT, "nothing")).toBeNull()
  })
})
