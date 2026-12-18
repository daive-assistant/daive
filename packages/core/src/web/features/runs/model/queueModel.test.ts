import {
  forecast,
  type GateRun,
  type GateState,
  literal,
  type QueueView,
  type RunSummary,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { RunsWebMessages } from "../messages.ts"
import {
  canStartNow,
  cutByRestartOf,
  endOf,
  entryMoveOf,
  folderLabelOf,
  type GroupMember,
  groupsOf,
  heldByMe,
  idsOfKeys,
  moveOf,
  moveToOf,
  previewOf,
  type ReasonContext,
  reasonRun,
  reasonText,
  sectionsOf,
  shiftsOf,
  standstillOf,
  standstillText,
  startRiskOf,
  type WaitingLine,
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
      quotaYield: null,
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
      {
        id: "w",
        status: "running",
        startedAt: NOW - 4 * MINUTE,
        steps: null,
        endsAt: NOW + 6 * MINUTE,
      },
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
    expect(reasonText({ _tag: "Slot", working: 4, atOnce: 4, alone: false }, "q", context)).toEqual(
      text("reason.slot", { n: 4 }),
    )
    expect(reasonText({ _tag: "Quota", resetsAt: NOW, yielding: null }, "q", context)).toEqual(
      text("reason.quota", { at: NOW }),
    )
    expect(
      reasonText(
        { _tag: "Quota", resetsAt: NOW, yielding: { window: "session", utilization: 84.6 } },
        "q",
        context,
      ),
    ).toEqual(text("reason.quotaYieldSession", { percent: 84, at: NOW }))
    expect(
      reasonText(
        { _tag: "Quota", resetsAt: NOW, yielding: { window: "week", utilization: 90 } },
        "q",
        context,
      ),
    ).toEqual(text("reason.quotaYieldWeek", { percent: 90, at: NOW }))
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

describe("moving Up next", () => {
  // One place, ten minutes each: `w` ends at +10, then a, b and c in their turn.
  const busy = view([working("w", NOW), queued("a", 1), queued("b", 2), queued("c", 3)], {
    atOnce: 1,
  })
  const startsOf = (moved: typeof busy) =>
    [...forecast(moved.state, moved.typicalMs, NOW)].map(([id, expected]) => [
      id,
      expected._tag === "At" ? (expected.at - NOW) / MINUTE : expected._tag,
    ])

  it("plays the gate's order on the ranks a move would write", () => {
    expect(startsOf(busy)).toEqual([
      ["a", 10],
      ["b", 20],
      ["c", 30],
    ])
    expect(startsOf(previewOf(busy, ["c"], { _tag: "First" }))).toEqual([
      ["c", 10],
      ["a", 20],
      ["b", 30],
    ])
    expect(startsOf(previewOf(busy, ["a"], { _tag: "After", run: "b" }))).toEqual([
      ["b", 10],
      ["a", 20],
      ["c", 30],
    ])
    // A neighbour that left: nothing moves.
    expect(previewOf(busy, ["a"], { _tag: "After", run: "gone" })).toBe(busy)
  })

  it("finds the one row a gesture moved, and where it goes for the gate", () => {
    expect(moveOf(["a", "b", "c"], ["c", "a", "b"])).toEqual({
      ids: ["c"],
      to: { _tag: "First" },
    })
    expect(moveOf(["a", "b", "c"], ["b", "c", "a"])).toEqual({
      ids: ["a"],
      to: { _tag: "After", run: "c" },
    })
    // Two rows that swap: either was lifted, the order is the same.
    const swap = moveOf(["a", "b", "c"], ["a", "c", "b"])
    expect(swap).not.toBeNull()
    const moved = previewOf(busy, swap?.ids ?? [], swap?.to ?? { _tag: "First" })
    expect(startsOf(moved).map(([id]) => id)).toEqual(["a", "c", "b"])
    expect(moveOf(["a", "b"], ["a", "b"])).toBeNull()
    expect(moveToOf(null)).toEqual({ _tag: "First" })
    expect(moveToOf("b")).toEqual({ _tag: "After", run: "b" })
  })

  it("says which times change, to the minute, and which way", () => {
    const before = forecast(busy.state, busy.typicalMs, NOW)
    const moved = previewOf(busy, ["c"], { _tag: "First" })
    const after = forecast(moved.state, moved.typicalMs, NOW)
    expect([...shiftsOf(before, after)]).toEqual([
      ["a", { from: NOW + 10 * MINUTE, to: NOW + 20 * MINUTE, way: "later" }],
      ["b", { from: NOW + 20 * MINUTE, to: NOW + 30 * MINUTE, way: "later" }],
      ["c", { from: NOW + 30 * MINUTE, to: NOW + 10 * MINUTE, way: "sooner" }],
    ])
    expect(shiftsOf(before, before).size).toBe(0)
  })

  it("says when a move changes nothing: another family writes in its folder until it ends", () => {
    const api = { folder: "api", target: null, claude: false }
    const held = view([
      working("w", NOW, { claims: api }),
      queued("a", 1, { claims: api }),
      queued("b", 2),
    ])
    const moved = previewOf(held, ["a"], { _tag: "Last" })
    const standstill = standstillOf(moved, "a", undefined, NOW)
    expect(standstill).toEqual({
      reason: { _tag: "Folder", folder: "api", run: "w" },
      until: NOW + 10 * MINUTE,
    })
    expect(
      standstillText(
        standstill ?? { reason: { _tag: "Target", run: "w" }, until: null },
        () => "Review",
      ),
    ).toEqual(text("queue.standstillFolder", { action: "Review", at: NOW + 10 * MINUTE }))
    expect(
      standstillText({ reason: { _tag: "Target", run: "w" }, until: null }, () => null),
    ).toEqual(text("queue.standstill"))
    // Its time changes, or nothing holds it: no such sentence.
    expect(standstillOf(moved, "a", { from: 0, to: 1, way: "later" }, NOW)).toBeNull()
    expect(standstillOf(moved, "b", undefined, NOW)).toBeNull()
  })

  it("offers Start now but past my go-ahead and a missing plugin, and asks before a folder", () => {
    const folder = { _tag: "Folder", folder: "api", run: "w" } as const
    expect(canStartNow([{ _tag: "Slot", working: 1, atOnce: 1, alone: false }, folder])).toBe(true)
    expect(canStartNow([{ _tag: "Approval", note: null }])).toBe(false)
    expect(canStartNow([{ _tag: "KindMissing", kind: "agent" }])).toBe(false)
    expect(startRiskOf([{ _tag: "Paused", only: "all" }, folder])).toEqual(folder)
    expect(startRiskOf([{ _tag: "Paused", only: "all" }])).toBeNull()
  })
})

describe("batches in Up next", () => {
  const line = (id: string): WaitingLine => ({
    id,
    position: null,
    reasons: [],
    expected: undefined,
    note: null,
    changes: [],
  })
  const member = (id: string, group: string | null, status: GroupMember["status"] = "queued") => ({
    id,
    group,
    status,
  })
  // Twelve merge requests in one batch: three done, one working, eight up next; a run of mine
  // between two of them.
  const batch = [
    member("d1", "g", "succeeded"),
    member("d2", "g", "failed"),
    member("d3", "g", "cancelled"),
    member("w1", "g", "running"),
    ...["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8"].map((id) => member(id, "g")),
  ]
  const lines = ["a", "q1", "q2", "q3", "q4", "q5", "b", "q6", "q7", "q8"].map(line)
  const members = [...batch, member("a", null), member("b", "other")]

  it("folds more than three neighbours of one batch into one line, which tells how far it went", () => {
    const entries = groupsOf(lines, members)
    expect(entries.map((entry) => entry.key)).toEqual(["a", "batch:g:q1", "b", "q6", "q7", "q8"])
    const [, folded] = entries
    expect(folded?._tag === "Batch" ? folded.counts : null).toEqual({
      done: 3,
      working: 1,
      waiting: 8,
    })
    expect(folded?._tag === "Batch" ? folded.lines.map((one) => one.id) : []).toEqual([
      "q1",
      "q2",
      "q3",
      "q4",
      "q5",
    ])
  })

  it("keeps three neighbours, and lines of no batch, as they are", () => {
    const entries = groupsOf(["q1", "q2", "q3"].map(line), members)
    expect(entries.map((entry) => entry._tag)).toEqual(["Line", "Line", "Line"])
    expect(groupsOf([], members)).toEqual([])
  })

  it("moves a folded line as all its runs, in their order, after the last run above it", () => {
    const entries = groupsOf(lines, members)
    expect(idsOfKeys(entries, ["batch:g:q1", "a"])).toEqual(["q1", "q2", "q3", "q4", "q5", "a"])
    expect(entryMoveOf(entries, ["batch:g:q1"], null)).toEqual({
      ids: ["q1", "q2", "q3", "q4", "q5"],
      to: { _tag: "First" },
    })
    expect(entryMoveOf(entries, ["a"], "batch:g:q1")).toEqual({
      ids: ["a"],
      to: { _tag: "After", run: "q5" },
    })
  })
})
