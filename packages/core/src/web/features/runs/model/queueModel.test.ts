import {
  type GateRun,
  type GateState,
  literal,
  type QueueView,
  type RunSummary,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { RunsWebMessages } from "../messages.ts"
import {
  cutByRestartOf,
  endOf,
  folderLabelOf,
  heldByMe,
  type ReasonContext,
  reasonRun,
  reasonText,
  sectionsOf,
} from "./queueModel.ts"

const NOW = 50_000_000
const MINUTE = 60_000
const text = RunsWebMessages.text

const run = (id: string, more: Partial<GateRun> = {}): GateRun => ({
  id,
  parent: null,
  kind: "agent",
  subject: "agent:review",
  status: "queued",
  createdAt: NOW - MINUTE,
  startedAt: null,
  updatedAt: NOW - MINUTE,
  alone: false,
  claims: { folder: null, target: null, claude: false },
  hold: {
    since: NOW - MINUTE,
    rank: 0,
    notBefore: null,
    approval: false,
    tries: 0,
    note: null,
    changes: [],
  },
  ...more,
})

const queued = (id: string, rank: number, more: Partial<GateRun> = {}): GateRun => {
  const base = run(id, more)
  return { ...base, hold: base.hold === null ? null : { ...base.hold, rank, ...more.hold } }
}

const working = (id: string, startedAt: number, more: Partial<GateRun> = {}) =>
  run(id, { status: "running", startedAt, hold: null, ...more })

const view = (
  runs: ReadonlyArray<GateRun>,
  limits: Partial<GateState["limits"]> = {},
  typicalMs: Readonly<Record<string, number>> = { "agent:review": 10 * MINUTE },
): QueueView => ({
  state: {
    runs,
    kinds: ["agent"],
    limits: {
      atOnce: 2,
      aloneAtOnce: 1,
      paused: false,
      alonePaused: false,
      quotaUntil: null,
      ...limits,
    },
  },
  typicalMs,
  ready: true,
})

describe("sectionsOf", () => {
  it("says what works, what waits for me and what is up next, each with why and around when", () => {
    const sections = sectionsOf(
      view([
        working("w", NOW - 4 * MINUTE, { claims: { folder: "api", target: null, claude: false } }),
        queued("mine", 1, {
          hold: {
            since: NOW,
            rank: 1,
            notBefore: null,
            approval: true,
            tries: 0,
            note: literal("Its plan changed."),
            changes: [{ what: "base", before: "main", after: "dev" }],
          },
        }),
        queued("a", 2),
        queued("b", 3, { claims: { folder: "api", target: null, claude: false } }),
      ]),
      NOW,
    )
    expect(sections.working).toEqual([
      { id: "w", status: "running", startedAt: NOW - 4 * MINUTE, steps: null, endsAt: NOW + 6 * MINUTE },
    ])
    expect(sections.taken).toBe(1)
    expect(sections.atOnce).toBe(2)
    expect(sections.approval.map((line) => [line.id, line.position, line.note])).toEqual([
      ["mine", null, literal("Its plan changed.")],
    ])
    expect(sections.approval[0]?.changes).toHaveLength(1)
    expect(sections.upNext.map((line) => [line.id, line.position])).toEqual([
      ["a", 1],
      ["b", 2],
    ])
    // `a` takes the free place now; `b` waits for the folder `w` holds.
    expect(sections.upNext[0]?.reasons).toEqual([])
    expect(sections.upNext[1]?.reasons.map((reason) => reason._tag)).toContain("Folder")
    expect(sections.upNext[1]?.expected?._tag).toBe("At")
    expect(sections.doneAt).not.toBeNull()
  })

  it("counts the steps under their root, never as lines", () => {
    const sections = sectionsOf(
      view([
        working("root", NOW - MINUTE),
        working("s1", NOW - MINUTE, { parent: "root" }),
        run("s2", { parent: "root", status: "succeeded", hold: null }),
        queued("s3", 1, { parent: "root" }),
      ]),
      NOW,
    )
    expect(sections.working.map((line) => line.id)).toEqual(["root"])
    expect(sections.working[0]?.steps).toEqual({ done: 1, total: 3, waiting: 1 })
    expect(sections.upNext).toEqual([])
  })

  it("has no time for Up next when a line has none, and says the queue is paused", () => {
    const sections = sectionsOf(view([queued("a", 1)], { paused: true }, {}), NOW)
    expect(sections.paused).toBe(true)
    expect(sections.upNext[0]?.reasons.map((reason) => reason._tag)).toEqual(["Paused"])
    expect(sections.doneAt).toBeNull()
  })
})

describe("endOf", () => {
  it("ends a usual time after its start, never sooner than a tenth of it from now", () => {
    const typical = { "agent:review": 10 * MINUTE }
    expect(endOf(working("w", NOW - 4 * MINUTE), typical, NOW)).toBe(NOW + 6 * MINUTE)
    expect(endOf(working("w", NOW - 30 * MINUTE), typical, NOW)).toBe(NOW + MINUTE)
    expect(endOf(working("w", NOW), {}, NOW)).toBeNull()
  })
})

describe("reasonText", () => {
  const context: ReasonContext = {
    labelOf: (id) => (id === "w" ? "Fix the pipeline" : null),
    targetOf: (id) => (id === "w" ? "!1042" : null),
    cut: (id) => id === "cut",
  }

  it("names the run that holds the folder or the target, and says the folder as I read it", () => {
    expect(reasonText({ _tag: "Folder", folder: "api#fix/login", run: "w" }, "q", context)).toEqual(
      text("reason.folder", { action: "Fix the pipeline", folder: "api · fix/login" }),
    )
    expect(reasonText({ _tag: "Folder", folder: "api", run: "x" }, "q", context)).toEqual(
      text("reason.folderAnother", { folder: "api" }),
    )
    expect(reasonText({ _tag: "Target", run: "w" }, "q", context)).toEqual(
      text("reason.target", { action: "Fix the pipeline", target: "!1042" }),
    )
    expect(reasonText({ _tag: "Target", run: "x" }, "q", context)).toEqual(
      text("reason.targetAnother"),
    )
  })

  it("says the restart cut the run that keeps the folder", () => {
    const cutContext = { ...context, labelOf: () => "Review" }
    expect(reasonText({ _tag: "Folder", folder: "api", run: "cut" }, "q", cutContext)).toEqual(
      text("reason.folderCut", { action: "Review", folder: "api" }),
    )
  })

  it("says the places, the quota, a later start and my go-ahead", () => {
    expect(
      reasonText({ _tag: "Slot", working: 4, atOnce: 4, alone: false }, "q", context),
    ).toEqual(text("reason.slot", { n: 4 }))
    expect(reasonText({ _tag: "Quota", resetsAt: NOW }, "q", context)).toEqual(
      text("reason.quota", { at: NOW }),
    )
    expect(reasonText({ _tag: "Later", at: NOW, note: null }, "q", context)).toEqual(
      text("reason.later", { at: NOW }),
    )
    expect(reasonText({ _tag: "Approval", note: null }, "q", context)).toEqual(
      text("reason.approval"),
    )
  })

  it("links a reason to the run it names, and holds the time of what I hold", () => {
    expect(reasonRun({ _tag: "Folder", folder: "api", run: "w" })).toBe("w")
    expect(reasonRun({ _tag: "Slot", working: 1, atOnce: 1, alone: false })).toBeNull()
    expect(heldByMe([{ _tag: "Approval", note: null }])).toBe(true)
    expect(heldByMe([{ _tag: "Paused", only: "alone" }])).toBe(false)
    expect(folderLabelOf("api#fix/login")).toBe("api · fix/login")
  })
})

describe("cutByRestartOf", () => {
  it("keeps the roots a restart cut after they started, not those I paused", () => {
    const summary = (id: string, more: Partial<RunSummary>) => ({ id, ...more }) as RunSummary
    const runs = [
      summary("cut", { parent: null, status: "interrupted", paused: false, startedAt: NOW }),
      summary("paused", { parent: null, status: "interrupted", paused: true, startedAt: NOW }),
      summary("step", { parent: "cut", status: "interrupted", paused: false, startedAt: NOW }),
      summary("never", { parent: null, status: "interrupted", paused: false, startedAt: null }),
    ]
    expect(cutByRestartOf(runs).map((one) => one.id)).toEqual(["cut"])
  })
})
