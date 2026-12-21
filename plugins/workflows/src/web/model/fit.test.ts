import type { FieldType } from "@daive/sdk/contracts"
import { type Launchable, literal, type RunSummary } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { FINDING, input, MR } from "../../shared/testFixtures.ts"
import { fitsAfter, followersOf, type Gave } from "./fit.ts"

const FINDINGS = { list: FINDING } as FieldType

const action = (
  key: string,
  more: Partial<Launchable> & Pick<Launchable, "inputs">,
): Launchable => {
  const [kind = "", name = ""] = key.split(":")
  return {
    subject: { kind, name },
    digest: `${key}#1`,
    label: literal(name),
    description: literal(name),
    outputs: [],
    bindings: [{ kind: MR }],
    placement: { _tag: "Here" },
    effects: "local",
    issues: [],
    ...more,
  }
}

/** What « Review for correctness » gave: 4 findings and a report. */
const GAVE: ReadonlyArray<Gave> = [
  { name: "findings", type: FINDINGS, count: 4 },
  { name: "report", type: "markdown" },
]

const fix = action("agent:fix-findings", {
  inputs: [input("findings", FINDINGS), input("focus", "string", false)],
})
const post = action("agent:post-review", {
  inputs: [input("comments", FINDINGS)],
  effects: "external",
})
const changelog = action("agent:changelog", { inputs: [input("notes", "markdown")] })
const backport = action("agent:backport", { inputs: [input("branch", "branch")] })
const rebase = action("agent:rebase", { inputs: [] })
const elsewhere = action("agent:deploy", {
  inputs: [input("notes", "markdown")],
  bindings: [{ kind: "linear.issue" }],
})
const broken = action("agent:broken", {
  inputs: [input("findings", FINDINGS)],
  issues: [{ code: "x" }],
})
const loose = action("agent:note", { inputs: [input("note", "markdown")], bindings: [] })
const idle = action("agent:idle", { inputs: [], bindings: [] })

const order = (fits: ReturnType<typeof fitsAfter>) => fits.map((fit) => fit.action)

describe("fitsAfter", () => {
  it("fills an input by the output of its name, else of its type when it is the only one", () => {
    const [fixed] = fitsAfter(GAVE, MR, [fix])
    expect(fixed?.inputs).toEqual([
      { input: "findings", taken: "findings", candidates: [], needed: true },
    ])
    const [posted] = fitsAfter(GAVE, MR, [post])
    expect(posted?.inputs[0]?.taken).toBe("findings")
    const [noted] = fitsAfter(GAVE, MR, [changelog])
    expect(noted?.inputs[0]?.taken).toBe("report")
  })

  it("leaves a tie empty, its candidates first", () => {
    const two: ReadonlyArray<Gave> = [
      { name: "report", type: "markdown" },
      { name: "summary", type: "markdown" },
    ]
    const [noted] = fitsAfter(two, MR, [changelog])
    expect(noted?.inputs).toEqual([
      { input: "notes", taken: null, candidates: ["report", "summary"], needed: true },
    ])
    expect(noted?.ready).toBe(false)
    expect(noted?.missing).toEqual(["notes"])
  })

  it("lets the target pass when the action takes its kind, and leaves out the others", () => {
    const fits = fitsAfter(GAVE, MR, [fix, elsewhere, broken, idle, loose])
    // `deploy` takes another kind, `broken` has an issue, `idle` takes nothing of it.
    expect(order(fits)).toEqual(["agent:fix-findings", "agent:note"])
    expect(fits.find((fit) => fit.action === "agent:note")?.onTarget).toBe(false)
    // With no target, only what takes an output and needs none.
    expect(order(fitsAfter(GAVE, null, [fix, loose, rebase]))).toEqual(["agent:note"])
  })

  it("ranks all filled first, then inputs taken, then launched after, then the name", () => {
    const two = action("agent:two", {
      inputs: [input("findings", FINDINGS), input("report", "markdown")],
    })
    const fits = fitsAfter(GAVE, MR, [backport, rebase, changelog, post, fix, two])
    expect(order(fits)).toEqual([
      "agent:two",
      // One input taken each, by name.
      "agent:changelog",
      "agent:fix-findings",
      "agent:post-review",
      // Ready on the target alone.
      "agent:rebase",
      // One more thing.
      "agent:backport",
    ])
    expect(fits.at(-1)?.missing).toEqual(["branch"])
    const after = new Map([["agent:post-review", 3]])
    expect(order(fitsAfter(GAVE, MR, [changelog, post, fix], after))).toEqual([
      "agent:post-review",
      "agent:changelog",
      "agent:fix-findings",
    ])
  })

  it("fills the inputs its binding takes from the target with the target, never asked", () => {
    const bound = action("agent:fix-findings", {
      inputs: [
        input("mr", { target: MR }),
        input("branch", "branch"),
        input("findings", FINDINGS),
      ],
      bindings: [
        {
          kind: MR,
          role: "mr",
          inputs: { mr: { from: "target" }, branch: { from: "target", field: "source_branch" } },
        },
      ],
    })
    const [fixed] = fitsAfter(GAVE, MR, [bound])
    expect(fixed?.ready).toBe(true)
    expect(fixed?.inputs).toEqual([
      { input: "findings", taken: "findings", candidates: [], needed: true },
    ])
  })

  it("does not count an input with a default as missing", () => {
    const withDefault = action("agent:port", {
      inputs: [{ ...input("branch", "branch"), default: "main" }],
    })
    const [port] = fitsAfter(GAVE, MR, [withDefault])
    expect(port?.ready).toBe(true)
    expect(port?.missing).toEqual([])
  })
})

const summary = (
  id: string,
  name: string,
  createdAt: number,
  target: string,
  parent: string | null = null,
): RunSummary =>
  ({
    id,
    subject: { kind: "agent", name },
    targets: { target: [{ kind: MR, id: target, label: target }] },
    parent,
    createdAt,
  }) as unknown as RunSummary

describe("followersOf", () => {
  it("counts the run I launched next on the same target, steps left out", () => {
    const runs = [
      summary("1", "review", 1, "a"),
      summary("2", "fix-findings", 2, "a"),
      summary("3", "review", 3, "b"),
      summary("4", "fix-findings", 4, "b", "9"),
      summary("5", "post-review", 5, "b"),
      summary("6", "post-review", 6, "c"),
    ]
    expect(followersOf(runs, "agent:review")).toEqual(
      new Map([
        ["agent:fix-findings", 1],
        ["agent:post-review", 1],
      ]),
    )
  })
})
