import { type LaunchDraft, literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  draftChanged,
  editsOf,
  inputChanged,
  keptTargets,
  resetInput,
  swapTarget,
  toggleTarget,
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
