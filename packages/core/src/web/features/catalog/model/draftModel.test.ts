import { type LaunchDraft, literal, type WorkspaceGit } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  draftChanged,
  editsOf,
  heldTargetsOf,
  inputChanged,
  keptTargets,
  resetInput,
  swapTarget,
  toggleTarget,
  uncommittedOf,
} from "./draftModel.ts"

const MR = "gitlab.merge_request"

const draft: LaunchDraft = {
  subject: { kind: "script", name: "ready-for-review" },
  label: literal("Ready for review"),
  why: "Put the fix up for review.",
  asked: {
    inputs: { reviewer: "lea" },
    targets: [
      { kind: MR, id: "42", label: "team/api!42" },
      { kind: MR, id: "43", label: "team/api!43" },
    ],
  },
  planned: [],
  outside: false,
}

describe("the card of a launch Claude drafted, as I correct it", () => {
  const initial = editsOf(draft, "api")

  it("starts as Claude wrote it, in the session's workspace when it planned none", () => {
    expect(initial).toEqual({
      inputs: { reviewer: "lea" },
      workspace: "api",
      targets: draft.asked.targets,
      off: [],
      note: "",
    })
    expect(draftChanged(draft, initial, initial)).toBe(false)
  })

  it("marks an input I changed, and takes it back to Claude's", () => {
    const changed = { ...initial, inputs: { reviewer: "max", extra: "x" } }
    expect(inputChanged(draft, changed, "reviewer")).toBe(true)
    expect(inputChanged(draft, changed, "extra")).toBe(true)
    expect(draftChanged(draft, changed, initial)).toBe(true)
    const back = resetInput(draft, resetInput(draft, changed, "reviewer"), "extra")
    expect(back.inputs).toEqual({ reviewer: "lea" })
    expect(draftChanged(draft, back, initial)).toBe(false)
  })

  it("leaves a target of a batch out, and keeps it again", () => {
    const off = toggleTarget(initial, `${MR}:43`)
    expect(keptTargets(off).map((one) => one.id)).toEqual(["42"])
    expect(draftChanged(draft, off, initial)).toBe(true)
    expect(keptTargets(toggleTarget(off, `${MR}:43`)).map((one) => one.id)).toEqual(["42", "43"])
  })

  it("changes a target in place, never to one already there", () => {
    const swapped = swapTarget(initial, 0, { kind: MR, id: "44", label: "team/api!44" })
    expect(swapped.targets.map((one) => one.label)).toEqual(["team/api!44", "team/api!43"])
    expect(draftChanged(draft, swapped, initial)).toBe(true)
    expect(swapTarget(initial, 0, { kind: MR, id: "43", label: "team/api!43" })).toBe(initial)
  })

  it("counts a workspace I picked as a change", () => {
    expect(draftChanged(draft, { ...initial, workspace: "web" }, initial)).toBe(true)
  })
})

describe("what the card says of where and when it runs", () => {
  const git: WorkspaceGit = {
    workspace: "api",
    status: {
      branch: "main",
      upstream: null,
      ahead: 0,
      behind: 0,
      files: [
        { path: "a.ts", code: " M" },
        { path: "b.ts", code: "??" },
        { path: "c.ts", code: " D" },
      ],
      truncated: false,
    },
    worktrees: [
      {
        workspace: "api",
        path: "/w/api-fix",
        branch: "fix",
        owned: true,
        locked: null,
        prunable: false,
        ahead: 1,
        behind: 0,
        dirty: 2,
        prepared: null,
        answering: [],
      },
    ],
    readAt: 0,
    failure: null,
  }

  it("counts the uncommitted files of the session's folder, as git read it", () => {
    expect(uncommittedOf({ checkout: { _tag: "Main" } }, git)).toBe(3)
    expect(
      uncommittedOf({ checkout: { _tag: "Existing", branch: "fix", path: "/w/api-fix" } }, git),
    ).toBe(2)
    expect(
      uncommittedOf({ checkout: { _tag: "Isolated", name: "x", branch: "x", base: null } }, git),
    ).toBeNull()
    expect(uncommittedOf({ checkout: { _tag: "Main" } }, null)).toBeNull()
  })

  it("names the run under way on a target of an exclusive action, which the batch waits for", () => {
    const subject = { kind: "script", name: "ready-for-review" }
    const targets = draft.asked.targets
    const runs = [
      { id: "run-1", status: "running" as const, claims: claimOn("42") },
      { id: "run-2", status: "succeeded" as const, claims: claimOn("43") },
    ]
    expect([...heldTargetsOf({ subject, exclusive: true }, targets, runs)]).toEqual([
      [`${MR}:42`, "run-1"],
    ])
    // Not exclusive: nothing holds a target.
    expect(heldTargetsOf({ subject }, targets, runs).size).toBe(0)
  })
})

/** What a run of `script:ready-for-review` on the merge request `id` takes. */
const claimOn = (id: string) => ({
  folder: null,
  target: `script:ready-for-review@${MR}:${id}`,
  claude: false,
})
