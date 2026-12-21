import type { FieldType } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import type { WorkflowDocument } from "../../shared/document.ts"
import type { Trace } from "../../shared/rpcs.ts"
import { FINDING, output } from "../../shared/testFixtures.ts"
import { gaveOf, withThen } from "./then.ts"

const FINDINGS = { list: FINDING } as FieldType

const TRACE: Trace = { version: 1, request: null, run: null, adopt: {}, items: null }

/** The bench `Then` opens on a finished review: its one step, the run adopted for it. */
const REVIEWED: WorkflowDocument = {
  version: 1,
  label: "Review",
  bindings: [{ kind: "gitlab.merge_request" }],
  steps: [{ id: "review", kind: "action", action: "agent:review" }],
}
const ADOPTED: Trace = { ...TRACE, adopt: { review: "run-1" } }
const FROM_REVIEW = { run: "run-1", action: "agent:review", whole: false }

describe("gaveOf", () => {
  it("keeps the declared outputs that hold a value, with the length of a list", () => {
    const specs = [output("findings", FINDINGS), output("report", "markdown")]
    expect(gaveOf({ findings: [{}, {}], report: null }, specs)).toEqual([
      { name: "findings", type: FINDINGS, count: 2 },
    ])
  })
})

describe("withThen", () => {
  it("adds the action at the end, its inputs read from the adopted step", () => {
    const next = withThen(REVIEWED, ADOPTED, FROM_REVIEW, {
      _tag: "Action",
      action: "agent:fix-findings",
      name: "fix-findings",
      inputs: { findings: "findings" },
    })
    expect(next.steps).toEqual([
      REVIEWED.steps[0],
      {
        id: "fix-findings",
        kind: "action",
        action: "agent:fix-findings",
        inputs: { findings: "{{ review.findings }}" },
      },
    ])
  })

  it("adds a For each over the run's list", () => {
    const next = withThen(REVIEWED, ADOPTED, FROM_REVIEW, {
      _tag: "Kind",
      kind: "each",
      each: "findings",
    })
    expect(next.steps[1]).toEqual({
      id: "each",
      kind: "each",
      of: "{{ review.findings }}",
      steps: [],
    })
  })

  it("reads a workflow's run through its outputs, and adds after its last step", () => {
    const workflow: WorkflowDocument = {
      ...REVIEWED,
      steps: [...REVIEWED.steps, { id: "fix", kind: "action", action: "agent:fix" }],
      outputs: { findings: "{{ review.findings }}" },
    }
    const next = withThen(
      workflow,
      { ...TRACE, run: "run-9" },
      { run: "run-9", action: "workflow:review-then-fix", whole: true },
      { _tag: "Action", action: "agent:post", name: "post", inputs: { comments: "findings" } },
    )
    expect(next.steps.map((step) => step.id)).toEqual(["review", "fix", "post"])
    expect(next.steps[2]).toMatchObject({ inputs: { comments: "{{ review.findings }}" } })
  })

  it("reads a step of a workflow's run through the step that ran its action", () => {
    const next = withThen(
      REVIEWED,
      { ...TRACE, run: "run-9" },
      { run: "run-3", action: "agent:review", whole: false },
      { _tag: "Action", action: "agent:post", name: "post", inputs: { comments: "findings" } },
    )
    expect(next.steps[1]).toMatchObject({ inputs: { comments: "{{ review.findings }}" } })
  })
})
