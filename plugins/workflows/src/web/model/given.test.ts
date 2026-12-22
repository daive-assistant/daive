import { describe, expect, it } from "vitest"
import type { Step, WorkflowDocument } from "../../shared/document.ts"
import { catalog, MR } from "../../shared/testFixtures.ts"
import { targetGivenOf } from "./given.ts"

const document = (more: Partial<WorkflowDocument> = {}): WorkflowDocument => ({
  version: 1,
  label: "",
  steps: [],
  ...more,
})
const review: Step = { id: "review", kind: "action", action: "agent:review" }

describe("what a step gets from its target", () => {
  it("is the workflow's target when its action takes one of that kind", () => {
    const given = targetGivenOf(document({ bindings: [{ kind: MR }] }), review, [], catalog)
    expect(given.kind).toBe(MR)
    expect(given.filled.size).toBeGreaterThan(0)
  })

  it("is still to be named when the workflow starts from nothing", () => {
    const given = targetGivenOf(document(), review, [], catalog)
    expect(given.kind).toBe(MR)
    expect(given.filled.size).toBe(0)
  })

  it("is nothing for a step that takes no target", () => {
    const ask: Step = { id: "ask", kind: "ask", question: "Go on?" }
    expect(targetGivenOf(document(), ask, [], catalog).kind).toBeNull()
    const gone: Step = { id: "gone", kind: "action", action: "agent:gone" }
    expect(targetGivenOf(document(), gone, [], catalog).kind).toBeNull()
  })
})
