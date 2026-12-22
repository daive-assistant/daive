import { describe, expect, it } from "@effect/vitest"
import type { Step, WorkflowDocument } from "../../shared/document.ts"
import {
  caughtUp,
  isForeign,
  issuesByCard,
  keyOfStep,
  nearestCard,
  readAs,
  recapOf,
  watchesUnfollowed,
  wroteAs,
} from "./bench.ts"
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

  it("never takes for another's what the file held before my own writes", () => {
    const read = readAs(DOCUMENT, "d1")
    const wrote = wroteAs(wroteAs(read, DOCUMENT, "d2"), DOCUMENT, "d3")
    // The watch is late: it still says the file as it was, then my first write.
    expect(isForeign(wrote, "d1")).toBe(false)
    expect(isForeign(caughtUp(wrote, "d2"), "d2")).toBe(false)
    expect(isForeign(wrote, "d3")).toBe(false)
    expect(isForeign(wrote, "claude")).toBe(true)
    // Once it told my last write, an older file is a change again: somebody put it back.
    const caught = caughtUp(wrote, "d3")
    expect(isForeign(caught, "d3")).toBe(false)
    expect(isForeign(caught, "d1")).toBe(true)
    expect(caughtUp(caught, "d3")).toBe(caught)
  })

  it("shows an issue on the deepest step it is about, or on the Launch card", () => {
    const issue = (at?: string) => ({
      code: "workflows.issue.x",
      ...(at === undefined ? {} : { at }),
    })
    const by = issuesByCard(DOCUMENT, [
      issue("steps.1.steps.0.question"),
      issue("steps.1.until"),
      issue("bindings.0"),
      issue(),
    ])
    expect([...by.entries()].map(([card, list]) => [card, list.length])).toEqual([
      [START, 2],
      ["green", 1],
      ["b", 1],
    ])
  })

  it("goes from card to card with the arrows", () => {
    const graph = graphOf(DOCUMENT, null, {})
    expect(nearestCard(graph.nodes, null, "right")).toBe(START)
    expect(nearestCard(graph.nodes, START, "right")).toBe("a")
    expect(nearestCard(graph.nodes, "a", "right")).toBe("green")
    expect(nearestCard(graph.nodes, "green", "right")).toBe("b")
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
