import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { allSteps, type Step, WorkflowDocument } from "../../shared/document.ts"
import {
  addChoice,
  amended,
  duplicateStep,
  freshId,
  historyOf,
  idsOf,
  insertAfter,
  labelChoice,
  locate,
  moveStep,
  newStep,
  pushed,
  redone,
  removeStep,
  undone,
  wrapIn,
} from "./edit.ts"
import { graphOf } from "./graph.ts"

/** A random number from a seed, in `[0, n)`: the same seed draws the same document. */
const drawer = (seed: number) => {
  let state = (Math.abs(seed) % 2147483646) + 1
  return (n: number) => {
    state = (state * 48271) % 2147483647
    return state % n
  }
}

/** A valid workflow drawn from `seed`: every kind of step, blocks inside blocks, empty parts. */
const drawn = (seed: number): WorkflowDocument => {
  const draw = drawer(seed)
  let next = 0
  const steps = (depth: number): ReadonlyArray<Step> =>
    Array.from({ length: draw(depth === 0 ? 5 : 3) + (depth === 0 ? 1 : 0) }, () => step(depth))
  const step = (depth: number): Step => {
    const id = `s${next++}`
    switch (depth >= 2 ? draw(4) : draw(8)) {
      case 0:
        return { id, kind: "action", action: "agent:review" }
      case 1:
        return { id, kind: "function", function: "gitlab.post_review" }
      case 2:
        return { id, kind: "ask", question: "Go on?" }
      case 3:
        return { id, kind: "wait", for: "10 minutes" }
      case 4:
        return {
          id,
          kind: "if",
          cases: Array.from({ length: 1 + draw(2) }, () => ({
            when: "s0.ok",
            steps: steps(depth + 1),
          })),
          ...(draw(2) === 0 ? { otherwise: steps(depth + 1) } : {}),
        }
      case 5:
        return {
          id,
          kind: "parallel",
          branches: Array.from({ length: draw(3) }, (_, index) => ({
            label: `Branch ${index}`,
            steps: steps(depth + 1),
          })),
        }
      case 6:
        return { id, kind: "each", of: "{{ s0.findings }}", steps: steps(depth + 1) }
      default:
        return { id, kind: "repeat", until: "s0.ok", upTo: 3, steps: steps(depth + 1) }
    }
  }
  return { version: 1, label: "Drawn", steps: steps(0) }
}

const decodes = Schema.is(WorkflowDocument)

/** The ids of the document, in order, each once: unique, or the test says which. */
const ids = (document: WorkflowDocument) => allSteps(document.steps).map(({ step }) => step.id)

const valid = (document: WorkflowDocument) => {
  expect(decodes(document)).toBe(true)
  const all = ids(document)
  expect(new Set(all).size).toBe(all.length)
  // The canvas draws it.
  expect(() => graphOf(document, null, {})).not.toThrow()
}

const A: Step = { id: "a", kind: "ask", question: "A?" }
const B: Step = { id: "b", kind: "ask", question: "B?" }
const C: Step = { id: "c", kind: "ask", question: "C?" }

describe("the bench's edits", () => {
  it("moveStep and insertAfter keep a valid document, on random trees (property)", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const draw = drawer(seed * 7919)
      let document = drawn(seed)
      for (let turn = 0; turn < 12; turn++) {
        const all = ids(document)
        const pick = all[draw(all.length)] ?? null
        const before = [...all].sort()
        switch (draw(5)) {
          case 0:
          case 1: {
            if (pick === null) break
            document = moveStep(document, pick, draw(2) === 0 ? "up" : "down")
            // A move moves: the same steps, the step still there.
            expect(ids(document).sort()).toEqual(before)
            expect(locate(document, pick)).not.toBeNull()
            break
          }
          case 2: {
            const step = newStep(
              document,
              (["action", "ask", "each", "if"] as const)[draw(4)] ?? "ask",
            )
            document = insertAfter(document, pick, step)
            expect(ids(document)).toContain(step.id)
            expect(ids(document)).toHaveLength(all.length + 1)
            break
          }
          case 3: {
            if (pick === null) break
            document = wrapIn(
              document,
              pick,
              (["if", "parallel", "each", "repeat"] as const)[draw(4)] ?? "each",
            )
            expect(ids(document)).toHaveLength(all.length + 1)
            break
          }
          default: {
            if (pick === null || all.length < 3) break
            document = removeStep(document, pick)
            expect(ids(document)).not.toContain(pick)
          }
        }
        valid(document)
      }
    }
  })

  it("moves a step past another, into a block, out of it, and not past the ends", () => {
    const each: Step = { id: "each", kind: "each", of: "{{ input.list }}", steps: [B] }
    const document: WorkflowDocument = { version: 1, label: "", steps: [A, each, C] }
    // Down from before a block: first in it.
    const inside = moveStep(document, "a", "down")
    expect(locate(inside, "a")).toEqual({ slot: { block: "each", part: 0 }, index: 0 })
    // Up from its first place: out of it, before it.
    expect(moveStep(inside, "a", "up")).toEqual(document)
    // Up from after a block: last in it.
    expect(locate(moveStep(document, "c", "up"), "c")).toEqual({
      slot: { block: "each", part: 0 },
      index: 1,
    })
    // Down from the last of a block: after it.
    expect(locate(moveStep(document, "b", "down"), "b")).toEqual({
      slot: { block: null, part: 0 },
      index: 2,
    })
    // Two plain steps change places; the ends stay.
    const plain: WorkflowDocument = { version: 1, label: "", steps: [A, B] }
    expect(moveStep(plain, "a", "down").steps.map((one) => one.id)).toEqual(["b", "a"])
    expect(moveStep(plain, "a", "up")).toBe(plain)
    expect(moveStep(plain, "b", "down")).toBe(plain)
  })

  it("inserts first in a part, after a step, and never a taken id", () => {
    const repeat: Step = { id: "green", kind: "repeat", until: "x", upTo: 3, steps: [] }
    const document: WorkflowDocument = { version: 1, label: "", steps: [A, repeat] }
    const first = insertAfter(document, null, B, { block: "green", part: 0 })
    expect(locate(first, "b")).toEqual({ slot: { block: "green", part: 0 }, index: 0 })
    expect(insertAfter(first, "a", B)).toBe(first)
    expect(locate(insertAfter(first, "a", C), "c")).toEqual({
      slot: { block: null, part: 0 },
      index: 1,
    })
    expect(insertAfter(first, "nowhere", C)).toBe(first)
  })

  it("wraps a step in a block that takes its place", () => {
    const document: WorkflowDocument = { version: 1, label: "", steps: [A, B] }
    const wrapped = wrapIn(document, "b", "repeat")
    expect(wrapped.steps.map((one) => one.kind)).toEqual(["ask", "repeat"])
    expect(locate(wrapped, "b")?.slot.block).toBe("repeat")
  })

  it("makes ids that are free and never a reserved name", () => {
    const document: WorkflowDocument = { version: 1, label: "", steps: [A] }
    expect(freshId(document, "a")).toBe("a-2")
    expect(freshId(document, "Fix the findings")).toBe("fix-the-findings")
    expect(freshId(document, "input")).toBe("input-2")
    expect(freshId(document, "42")).toBe("step")
    expect(idsOf(document).has("a")).toBe(true)
  })

  it("undoes and redoes, a list of documents", () => {
    const one: WorkflowDocument = { version: 1, label: "", steps: [A] }
    const two = insertAfter(one, "a", B)
    const three = insertAfter(two, "b", C)
    let history = pushed(pushed(historyOf(one), two), three)
    history = undone(history)
    expect(history.present).toBe(two)
    history = undone(undone(history))
    expect(history.present).toBe(one)
    history = redone(history)
    expect(history.present).toBe(two)
    // A change after an undo forgets what could be redone.
    history = pushed(history, removeStep(two, "a"))
    expect(history.future).toEqual([])
    expect(pushed(history, history.present)).toBe(history)
  })

  it("keeps the letters of one field as one step of undo", () => {
    const document = { version: 1, label: "", steps: [] } as const
    const typed = amended(pushed(historyOf(document), { ...document, label: "a" }), {
      ...document,
      label: "ab",
    })
    expect(typed.present.label).toBe("ab")
    expect(undone(typed).present).toBe(document)
  })

  it("copies a step with what it holds, each with an id of its own, read in the copy", () => {
    const document: WorkflowDocument = {
      version: 1,
      label: "",
      steps: [
        {
          id: "each",
          kind: "each",
          of: "{{ review.findings }}",
          steps: [
            { id: "fix", kind: "action", action: "agent:fix" },
            { id: "ask", kind: "ask", question: "Keep {{ fix.report }}?" },
          ],
        },
        { id: "last", kind: "ask", question: "Done?" },
      ],
    }
    const { document: next, copy } = duplicateStep(document, "each")
    expect(copy).toBe("each-2")
    expect(next.steps.map((step) => step.id)).toEqual(["each", "each-2", "last"])
    expect(next.steps[1]).toEqual({
      id: "each-2",
      kind: "each",
      of: "{{ review.findings }}",
      steps: [
        { id: "fix-2", kind: "action", action: "agent:fix" },
        { id: "ask-2", kind: "ask", question: "Keep {{ fix-2.report }}?" },
      ],
    })
    expect(duplicateStep(document, "gone")).toEqual({ document, copy: null })
  })
})

describe("the answers of a question", () => {
  it("are read by a name made from their label, free among the others", () => {
    const yes = addChoice([], "Yes")
    expect(yes).toEqual([{ name: "yes", label: "Yes" }])
    expect(addChoice(yes, "Yes!").map((one) => one.name)).toEqual(["yes", "yes_2"])
    expect(labelChoice(yes, 0, "À relire, 2 fois")).toEqual([
      { name: "a_relire_2_fois", label: "À relire, 2 fois" },
    ])
    expect(labelChoice(yes, 0, "42")[0]?.name).toBe("answer")
  })
})
