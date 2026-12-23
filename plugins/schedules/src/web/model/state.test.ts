import type {
  ActionKindInfo,
  Launchable,
  RuleView,
  RunSummary,
  When,
  Workspace,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { DOCUMENT_VERSION } from "../../shared/document.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { startLineOf } from "./startLine.ts"
import { SCHEDULE_STATES, type StateContext, stateOf } from "./state.ts"
import { volumeOf } from "./volume.ts"

const NOW = Date.parse("2026-12-17T14:32:00Z")

const entry = (change: Partial<ScheduleEntry> = {}): ScheduleEntry => ({
  name: "weekly-digest",
  document: {
    version: DOCUMENT_VERSION,
    label: "Weekly digest",
    when: { _tag: "Days", days: ["mon"], at: ["09:00"] },
    action: "script:weekly-digest",
    inputs: {},
  },
  issues: [],
  digest: "d",
  file: "/p/schedules/weekly-digest.json",
  state: "kept",
  here: { on: true, from: NOW - 1000, when: "w" },
  ...change,
})

const launchable = (change: Partial<Launchable> = {}) =>
  ({ bindings: [], ...change }) as unknown as Launchable
const rule = (change: Partial<RuleView>) => ({ fellBack: null, ...change }) as unknown as RuleView
const workspace = { id: "api" } as unknown as Workspace

const context = (change: Partial<StateContext> = {}): StateContext => ({
  rule: rule({ standing: "ask" }),
  launchable: launchable(),
  workspace,
  now: NOW,
  ...change,
})

describe("where a schedule stands", () => {
  it("takes the first state that holds, in the order of the table", () => {
    expect(stateOf(entry({ state: "unreadable", document: null }), context())).toBe("unreadable")
    expect(stateOf(entry({ state: "gone", document: null }), context())).toBe("gone")
    expect(stateOf(entry(), context({ launchable: null }))).toBe("actionGone")
    expect(stateOf(entry(), context({ workspace: null }))).toBe("needsFolder")
    expect(stateOf(entry({ here: null }), context())).toBe("offHere")
    expect(stateOf(entry({ here: { on: false, from: NOW, when: "w" } }), context())).toBe("offHere")
    expect(stateOf(entry({ here: { on: true, from: null, when: "w" } }), context())).toBe("paused")
    expect(stateOf(entry({ here: { on: true, from: NOW + 1, when: "w" } }), context())).toBe(
      "paused",
    )
    expect(
      stateOf(entry(), context({ launchable: launchable({ waitsAlone: { literal: "w" } }) })),
    ).toBe("needsApproval")
    expect(
      stateOf(entry(), context({ rule: rule({ standing: "ask", fellBack: { at: 1, run: "r" } }) })),
    ).toBe("fellBack")
    expect(stateOf(entry(), context({ rule: rule({ standing: "changed" }) }))).toBe("changed")
    expect(stateOf(entry(), context({ rule: rule({ standing: "shadow" }) }))).toBe("dryRun")
    expect(stateOf(entry(), context())).toBe("asksFirst")
    expect(stateOf(entry(), context({ rule: rule({ standing: "alone" }) }))).toBe("alone")
  })

  it("needs no folder for an action that works in none", () => {
    const anywhere = launchable({ bindings: [], placement: { _tag: "NoWorkspace" } })
    expect(stateOf(entry(), context({ launchable: anywhere, workspace: null }))).toBe("asksFirst")
  })

  it("holds nothing against it that is not read yet", () => {
    expect(
      stateOf(entry(), context({ rule: undefined, launchable: undefined, workspace: undefined })),
    ).toBe("asksFirst")
  })
})

const ran = (ms: number): RunSummary =>
  ({ startedAt: 1_000, endedAt: 1_000 + ms }) as unknown as RunSummary

describe("the volume of a schedule", () => {
  it("says how often in the unit that keeps it whole", () => {
    const weekly = volumeOf([], { _tag: "Days", days: ["mon"], at: ["09:00"] }, "UTC")
    expect(weekly.often).toEqual({ key: "schedules.volume.perWeek", params: { n: 1 } })
    const every = volumeOf([], { _tag: "Every", minutes: 15 }, "UTC")
    expect(every.often).toEqual({ key: "schedules.volume.perDay", params: { n: 96 } })
  })

  it("knows the usual duration once three runs ended: the median of the last ten", () => {
    const when = { _tag: "Every", minutes: 60 } as const
    expect(volumeOf([ran(10), ran(20)], when, "UTC").usualMs).toBeNull()
    expect(volumeOf([ran(10), ran(30), ran(20)], when, "UTC").usualMs).toBe(20)
    // The newest ten only: an older, slower run does not count.
    const many = [...Array.from({ length: 10 }, () => ran(5)), ran(1_000_000)]
    expect(volumeOf(many, when, "UTC").usualMs).toBe(5)
  })
})

describe("the order of the states", () => {
  it("is the order of the table of screen 4", () => {
    expect(SCHEDULE_STATES).toEqual([
      "unreadable",
      "gone",
      "actionGone",
      "needsFolder",
      "offHere",
      "paused",
      "needsApproval",
      "fellBack",
      "changed",
      "dryRun",
      "asksFirst",
      "alone",
    ])
  })
})

const kind = (change: Partial<ActionKindInfo>): ActionKindInfo => ({
  kind: "agent",
  plugin: "agents",
  label: { literal: "Agent" },
  ...change,
})
const agent = kind({ dryRuns: true, alwaysOpensSession: true })
const script = kind({
  kind: "script",
  plugin: "scripts",
  dryRuns: true,
  dryRunNotice: { before: { literal: "Its commands run." }, after: { literal: "They ran." } },
})
const session = kind({ kind: "session", plugin: "core", alwaysOpensSession: true })

const WEEKLY: When = { _tag: "Days", days: ["mon"], at: ["09:00"] }
const FIVE_A_DAY: When = {
  _tag: "Days",
  days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
  at: ["08:00", "10:00", "12:00", "14:00", "16:00"],
}
const EVERY_10: When = { _tag: "Every", minutes: 10 }

const keyOf = (line: ReturnType<typeof startLineOf>) =>
  "key" in line.text ? line.text.key : line.text.literal

describe("the line above Create", () => {
  it("says each row of screen 2, exactly", () => {
    expect(startLineOf("agent:review", agent, WEEKLY, "UTC")).toEqual({
      text: { key: "schedules.start.dryRun" },
      blocks: false,
    })
    expect(startLineOf("script:weekly-digest", script, WEEKLY, "UTC")).toEqual({
      text: { key: "schedules.start.dryRunScript" },
      blocks: false,
      notHeld: { literal: "Its commands run." },
    })
    expect(keyOf(startLineOf("session:new", session, WEEKLY, "UTC"))).toBe("schedules.start.ask")
    expect(startLineOf("session:new", session, FIVE_A_DAY, "UTC")).toEqual({
      text: { key: "schedules.issue.tooOftenSession" },
      blocks: true,
      makeAgent: true,
    })
    expect(startLineOf("agent:review", agent, EVERY_10, "UTC")).toEqual({
      text: { key: "schedules.issue.tooOftenClaude" },
      blocks: true,
    })
    expect(startLineOf("agent:review", agent, { _tag: "Once", at: NOW + 1 }, "UTC")).toEqual({
      text: { key: "schedules.start.once" },
      blocks: false,
    })
    expect(startLineOf("agent:review", agent, null, "UTC")).toEqual({
      text: { key: "schedules.start.noWhen" },
      blocks: true,
    })
  })

  it("takes the first that holds: no moment, once, too often, then how it starts", () => {
    expect(keyOf(startLineOf("session:new", session, null, "UTC"))).toBe("schedules.start.noWhen")
    expect(keyOf(startLineOf("session:new", session, { _tag: "Once", at: NOW + 1 }, "UTC"))).toBe(
      "schedules.start.once",
    )
    // Too often for a new session wins over the bound of what opens Claude.
    expect(keyOf(startLineOf("session:new", session, EVERY_10, "UTC"))).toBe(
      "schedules.issue.tooOftenSession",
    )
    // A script has no bound: every 10 minutes still starts as a dry run.
    expect(keyOf(startLineOf("script:weekly-digest", script, EVERY_10, "UTC"))).toBe(
      "schedules.start.dryRunScript",
    )
    // A kind not known now: it asks first.
    expect(keyOf(startLineOf("agent:gone", null, WEEKLY, "UTC"))).toBe("schedules.start.ask")
  })

  it("never says that a script writes nothing", () => {
    const line = startLineOf("script:weekly-digest", script, WEEKLY, "UTC")
    expect(JSON.stringify(line)).not.toContain("writes nothing")
  })
})
