import { describe, expect, it } from "vitest"
import { folderLabelOf, type ReasonContext, reasonText } from "./holdReason.ts"
import { SdkWebMessages } from "./messages.ts"

const NOW = 50_000_000
const text = SdkWebMessages.text

describe("reasonText", () => {
  const context: ReasonContext = {
    labelOf: (id) => (id === "w" ? "Fix the pipeline" : null),
    targetOf: (id) => (id === "w" ? "!1042" : null),
    cut: (id) => id === "cut",
  }

  it("names the run that holds the folder or the target, and says the folder as I read it", () => {
    expect(reasonText({ _tag: "Folder", folder: "api#fix/login", run: "w" }, "q", context)).toEqual(
      text("holdReason.folder", { action: "Fix the pipeline", folder: "api · fix/login" }),
    )
    expect(reasonText({ _tag: "Folder", folder: "api", run: "x" }, "q", context)).toEqual(
      text("holdReason.folderAnother", { folder: "api" }),
    )
    expect(reasonText({ _tag: "Target", run: "w" }, "q", context)).toEqual(
      text("holdReason.target", { action: "Fix the pipeline", target: "!1042" }),
    )
    expect(reasonText({ _tag: "Target", run: "x" }, "q", context)).toEqual(
      text("holdReason.targetAnother"),
    )
  })

  it("says the restart cut the run that keeps the folder", () => {
    const cutContext = { ...context, labelOf: () => "Review" }
    expect(reasonText({ _tag: "Folder", folder: "api", run: "cut" }, "q", cutContext)).toEqual(
      text("holdReason.folderCut", { action: "Review", folder: "api" }),
    )
  })

  it("says the places, the quota, a later start and my go-ahead", () => {
    expect(reasonText({ _tag: "Slot", working: 4, atOnce: 4, alone: false }, "q", context)).toEqual(
      text("holdReason.slot", { n: 4 }),
    )
    expect(reasonText({ _tag: "Quota", resetsAt: NOW, yielding: null }, "q", context)).toEqual(
      text("holdReason.quota", { at: NOW }),
    )
    expect(
      reasonText(
        { _tag: "Quota", resetsAt: NOW, yielding: { window: "session", utilization: 84.6 } },
        "q",
        context,
      ),
    ).toEqual(text("holdReason.quotaYieldSession", { percent: 84, at: NOW }))
    expect(
      reasonText(
        { _tag: "Quota", resetsAt: NOW, yielding: { window: "week", utilization: 90 } },
        "q",
        context,
      ),
    ).toEqual(text("holdReason.quotaYieldWeek", { percent: 90, at: NOW }))
    expect(reasonText({ _tag: "Later", at: NOW, note: null }, "q", context)).toEqual(
      text("holdReason.later", { at: NOW }),
    )
    expect(reasonText({ _tag: "Approval", note: null }, "q", context)).toEqual(
      text("holdReason.approval"),
    )
  })

  it("says a folder as I read it", () => {
    expect(folderLabelOf("api#fix/login")).toBe("api · fix/login")
  })
})
