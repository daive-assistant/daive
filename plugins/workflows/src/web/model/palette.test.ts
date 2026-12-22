import { describe, expect, it } from "@effect/vitest"
import type { WorkflowDocument } from "../../shared/document.ts"
import { stepOfType } from "./palette.ts"

const DOCUMENT: WorkflowDocument = {
  version: 1,
  label: "",
  steps: [{ id: "review", kind: "action", action: "agent:review" }],
}

describe("what the editor adds", () => {
  it("names a step after what it calls, its id free", () => {
    expect(stepOfType(DOCUMENT, "action:agent:review", "Review it")).toEqual({
      id: "review-2",
      kind: "action",
      label: "Review it",
      action: "agent:review",
    })
    expect(stepOfType(DOCUMENT, "function:gitlab.post_review", "Post a review")).toEqual({
      id: "post-review",
      kind: "function",
      label: "Post a review",
      function: "gitlab.post_review",
    })
  })

  it("makes a block, a question or a wait of its kind, and nothing of another", () => {
    expect(stepOfType(DOCUMENT, "kind:each", "For each")).toEqual({
      id: "each",
      kind: "each",
      of: "",
      steps: [],
    })
    expect(stepOfType(DOCUMENT, "kind:action", "Action")).toBeNull()
    expect(stepOfType(DOCUMENT, "card", "")).toBeNull()
  })
})
