import { describe, expect, it } from "@effect/vitest"
import type { WorkflowDocument } from "../../shared/document.ts"
import type { WorkflowEntry } from "../../shared/rpcs.ts"
import { filterWorkflows, kindChoices } from "./list.ts"

const entry = (name: string, document: Partial<WorkflowDocument> | null): WorkflowEntry => ({
  name,
  document: document === null ? null : { version: 1, label: name, steps: [], ...document },
  issues: [],
  digest: name,
  file: `workflows/${name}.json`,
  updatedAt: 0,
  draft: null,
  lastCostUsd: null,
})

const review = entry("review", {
  label: "Révision à trois",
  bindings: [{ kind: "gitlab.merge_request" }],
})
const triage = entry("triage", { bindings: [{ kind: "linear.issue" }] })
const nightly = entry("nightly", { description: "Every night, by itself" })
const broken = entry("broken", null)
const all = [review, triage, nightly, broken]

describe("the list of the workflows", () => {
  it("finds a workflow by every word of its name, label or description, accents aside", () => {
    expect(filterWorkflows(all, "revision trois", "all")).toEqual([review])
    expect(filterWorkflows(all, "night itself", "all")).toEqual([nightly])
    expect(filterWorkflows(all, "review night", "all")).toEqual([])
    expect(filterWorkflows(all, "  ", "all")).toEqual(all)
  })

  it("narrows to a kind of target, or to those launched by themselves", () => {
    expect(filterWorkflows(all, "", { kind: "linear.issue" })).toEqual([triage])
    expect(filterWorkflows(all, "", "itself")).toEqual([nightly])
  })

  it("offers a kind only when there is a choice", () => {
    expect(kindChoices(all)).toEqual([
      { filter: "all", count: 4 },
      { filter: { kind: "gitlab.merge_request" }, count: 1 },
      { filter: { kind: "linear.issue" }, count: 1 },
      { filter: "itself", count: 1 },
    ])
    expect(kindChoices([review, broken])).toEqual([])
  })
})
