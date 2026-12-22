import { draftLabelOf } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { authorWriting, draftsBeingWritten } from "../../shared/author.ts"
import type { WorkflowDocument } from "../../shared/document.ts"
import { changedSteps } from "./author.ts"

const BEFORE: WorkflowDocument = {
  version: 1,
  label: "Review, then fix",
  steps: [
    { id: "review", kind: "action", action: "agent:review" },
    {
      id: "green",
      kind: "repeat",
      until: "fix.done:true",
      upTo: 3,
      steps: [{ id: "fix", kind: "action", action: "agent:fix" }],
    },
  ],
}

const author = (label: string, status: "running" | "idle") => ({
  origin: { plugin: "workflows", kind: "author", label },
  status,
})

describe("Claude beside the bench", () => {
  it("flashes the steps added or changed, a block whose inside changed included", () => {
    const after: WorkflowDocument = {
      ...BEFORE,
      steps: [
        { id: "review", kind: "action", action: "agent:review" },
        {
          id: "green",
          kind: "repeat",
          until: "fix.done:true",
          upTo: 3,
          steps: [{ id: "fix", kind: "action", action: "agent:fix", inputs: { focus: "tests" } }],
        },
        { id: "ask", kind: "ask", question: "Post it?" },
      ],
    }
    expect(changedSteps(BEFORE, after)).toEqual(["green", "fix", "ask"])
    expect(changedSteps(BEFORE, BEFORE)).toEqual([])
  })

  it("knows the drafts Claude is in a turn in", () => {
    const sessions = [
      author(draftLabelOf("a"), "running"),
      author(draftLabelOf("b"), "idle"),
      { origin: { plugin: "agents", kind: "author", label: draftLabelOf("c") }, status: "running" },
    ] as const
    expect([...draftsBeingWritten(sessions as never)]).toEqual(["a"])
    expect(authorWriting(sessions as never, "a")).toBe(true)
    expect(authorWriting(sessions as never, "b")).toBe(false)
  })
})
