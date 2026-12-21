import { type CatalogSnapshot, literal, type RunStepHead } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import type { Step, WorkflowDocument } from "../../shared/document.ts"
import { catalog, MR } from "../../shared/testFixtures.ts"
import { fatesOf, printOf } from "./fates.ts"

const review = (id: string, focus = "all"): Step => ({
  id,
  kind: "action",
  action: "agent:review",
  inputs: { focus },
})

const doc = (steps: ReadonlyArray<Step>): WorkflowDocument => ({
  version: 1,
  label: "Test",
  bindings: [{ kind: MR }],
  steps,
})

/** A head as a try left it for `step` under `key`. */
const head = (
  key: string,
  step: Step,
  state: RunStepHead["state"] = "done",
  snapshot: CatalogSnapshot = catalog,
): [string, RunStepHead] => [
  key,
  {
    key,
    parent: null,
    title: literal(step.id),
    detail: null,
    state,
    run: `run-${key}`,
    startedAt: 0,
    endedAt: 1,
    error: null,
    print: printOf(step, snapshot, { inputs: {}, targets: [] }),
    keptFrom: null,
    costUsd: 1,
    took: null,
    seen: null,
  },
]

const THREE = [review("first"), review("second"), review("third")]

describe("fatesOf", () => {
  it("says every step runs, never run, when there was no try", () => {
    expect(fatesOf({ document: doc(THREE), catalog, heads: new Map() })).toEqual({
      first: { fate: "runs", why: "never" },
      second: { fate: "runs", why: "never" },
      third: { fate: "runs", why: "never" },
    })
  })

  it("keeps what is before the first change, and runs what follows it", () => {
    const heads = new Map(THREE.map((step) => head(step.id, step)))
    const changed = [review("first"), review("second", "tests"), review("third")]
    expect(fatesOf({ document: doc(changed), catalog, heads })).toEqual({
      first: { fate: "kept", why: "same" },
      second: { fate: "runs", why: "changed" },
      third: { fate: "runs", why: "after" },
    })
  })

  it("a label is not a change", () => {
    const heads = new Map(THREE.map((step) => head(step.id, step)))
    const labelled = THREE.map((step) => ({ ...step, label: `The ${step.id}` }))
    const fates = fatesOf({ document: doc(labelled), catalog, heads })
    expect(Object.values(fates).every((fate) => fate.fate === "kept")).toBe(true)
  })

  it("tells the action changed, and a step that failed", () => {
    const heads = new Map([
      head("first", THREE[0] as Step),
      head("second", THREE[1] as Step, "failed"),
    ])
    expect(fatesOf({ document: doc(THREE), catalog, heads }).second).toEqual({
      fate: "runs",
      why: "failed",
    })
    const changedAgent: CatalogSnapshot = {
      ...catalog,
      launchables: catalog.launchables.map((one) =>
        one.subject.name === "review" ? { ...one, digest: "review#2" } : one,
      ),
    }
    expect(fatesOf({ document: doc(THREE), catalog: changedAgent, heads }).first).toEqual({
      fate: "runs",
      why: "actionChanged",
    })
  })

  it("an adopted run keeps its step", () => {
    const fates = fatesOf({
      document: doc(THREE),
      catalog,
      heads: new Map(),
      adopt: { first: "done-review" },
    })
    expect(fates.first).toEqual({ fate: "kept", why: "same" })
    expect(fates.second).toEqual({ fate: "runs", why: "never" })
  })

  it("each branch of a parallel keeps its own; the block is kept when all of it is", () => {
    const fan = (focus: string): Step => ({
      id: "reviews",
      kind: "parallel",
      branches: [
        { label: "Security", steps: [review("security")] },
        { label: "Tests", steps: [review("tests", focus)] },
      ],
    })
    const before = fan("tests")
    const heads = new Map([
      head("reviews", before),
      head("security", review("security")),
      head("tests", review("tests", "tests")),
      head("after", review("after")),
    ])
    const same = fatesOf({ document: doc([before, review("after")]), catalog, heads })
    expect(same.reviews).toEqual({ fate: "kept", why: "same" })
    expect(same.after).toEqual({ fate: "kept", why: "same" })
    const changed = fatesOf({ document: doc([fan("coverage"), review("after")]), catalog, heads })
    expect(changed).toEqual({
      security: { fate: "kept", why: "same" },
      tests: { fate: "runs", why: "changed" },
      reviews: { fate: "runs", why: "changed" },
      after: { fate: "runs", why: "after" },
    })
  })

  it("a step inside an each is told by its first item", () => {
    const each: Step = {
      id: "each",
      kind: "each",
      of: "{{ input.list }}",
      steps: [review("say")],
    }
    const heads = new Map([head("each", each), head("each[0].say", review("say"))])
    expect(fatesOf({ document: doc([each]), catalog, heads })).toEqual({
      say: { fate: "kept", why: "same" },
      each: { fate: "kept", why: "same" },
    })
  })

  it("a read, a question and a wait are kept like any step; a changed one runs, and what follows", () => {
    const ask: Step = { id: "go", kind: "ask", question: "Go?" }
    const heads = new Map([head("go", ask), head("first", THREE[0] as Step)])
    expect(fatesOf({ document: doc([ask, THREE[0] as Step]), catalog, heads })).toEqual({
      go: { fate: "kept", why: "same" },
      first: { fate: "kept", why: "same" },
    })
    const asked: Step = { ...ask, question: "Go now?" }
    expect(fatesOf({ document: doc([asked, THREE[0] as Step]), catalog, heads })).toEqual({
      go: { fate: "runs", why: "changed" },
      first: { fate: "runs", why: "after" },
    })
  })
})
