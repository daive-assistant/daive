import type { RunSummary } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import type { WorkflowDocument } from "../../shared/document.ts"
import { estimateOf, historyOf } from "./estimate.ts"

const HISTORY = new Map([
  ["agent:review", 0.9],
  ["agent:fix", 0.5],
  ["agent:answer", 0.2],
])

const REVIEW_THEN_FIX: WorkflowDocument = {
  version: 1,
  label: "Review, then fix",
  steps: [
    { id: "review", kind: "action", action: "agent:review" },
    {
      id: "green",
      kind: "repeat",
      until: "ci.pipeline:success",
      upTo: 3,
      steps: [
        { id: "fix", kind: "action", action: "agent:fix" },
        { id: "ci", kind: "wait", for: "10 minutes" },
      ],
    },
    { id: "post", kind: "function", function: "gitlab.post_review" },
  ],
}

const EACH: WorkflowDocument = {
  version: 1,
  label: "Answer each thread",
  steps: [
    {
      id: "threads",
      kind: "each",
      of: "{{ input.threads }}",
      steps: [{ id: "answer", kind: "action", action: "agent:answer" }],
    },
  ],
}

describe("estimateOf", () => {
  it("adds what each action costs on average; a function, a question, a wait cost nothing", () => {
    expect(estimateOf(REVIEW_THEN_FIX, HISTORY)).toBeCloseTo(1.4)
  })

  it("leaves out what is kept", () => {
    expect(
      estimateOf(REVIEW_THEN_FIX, HISTORY, { fates: { review: { fate: "kept", why: "same" } } }),
    ).toBeCloseTo(0.5)
  })

  it("is nothing when an action that runs has no average yet", () => {
    const unknown = new Map([["agent:review", 0.9]])
    expect(estimateOf(REVIEW_THEN_FIX, unknown)).toBeNull()
    // Kept, it is not asked.
    expect(
      estimateOf(REVIEW_THEN_FIX, unknown, {
        fates: { green: { fate: "kept", why: "same" } },
      }),
    ).toBeCloseTo(0.9)
  })

  it("counts an each as many times as it tries items", () => {
    // The bench's try: one item.
    expect(estimateOf(EACH, HISTORY, { items: 1, counts: { threads: 200 } })).toBeCloseTo(0.2)
    // Run all: as many as the last try froze.
    expect(estimateOf(EACH, HISTORY, { items: null, counts: { threads: 200 } })).toBeCloseTo(40)
    // Never run: one.
    expect(estimateOf(EACH, HISTORY, { items: null })).toBeCloseTo(0.2)
  })

  it("takes an if's dearest case, and adds parallel branches", () => {
    const document: WorkflowDocument = {
      version: 1,
      label: "",
      steps: [
        {
          id: "which",
          kind: "if",
          cases: [{ when: "x", steps: [{ id: "a", kind: "action", action: "agent:fix" }] }],
          otherwise: [{ id: "b", kind: "action", action: "agent:review" }],
        },
        {
          id: "both",
          kind: "parallel",
          branches: [
            { label: "1", steps: [{ id: "c", kind: "action", action: "agent:fix" }] },
            { label: "2", steps: [{ id: "d", kind: "action", action: "agent:answer" }] },
          ],
        },
      ],
    }
    expect(estimateOf(document, HISTORY)).toBeCloseTo(0.9 + 0.7)
  })
})

const run = (name: string, cost: number | null, at: number, status = "succeeded"): RunSummary =>
  ({
    id: `${name}-${at}`,
    subject: { kind: "agent", name },
    status,
    usage: cost === null ? null : { costUsd: cost },
    endedAt: at,
    updatedAt: at,
  }) as unknown as RunSummary

describe("historyOf", () => {
  it("averages the last ended runs that say a cost, from three of them on", () => {
    const history = historyOf([
      run("review", 1, 1),
      run("review", 2, 2),
      run("review", 3, 3),
      run("review", null, 4),
      run("review", 9, 5, "running"),
      run("fix", 1, 1),
      run("fix", 1, 2),
    ])
    expect(history.get("agent:review")).toBeCloseTo(2)
    expect(history.has("agent:fix")).toBe(false)
  })
})
