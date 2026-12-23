import {
  DEFAULT_LATE,
  DEFAULT_RADAR_POLICY,
  DEFAULT_WORKTREE_POLICY,
  DEFAULT_WORKTREE_RECIPE,
  type Rule,
  type RuleSpec,
  type Workspace,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { DOCUMENT_VERSION, type ScheduleDocument } from "../../shared/document.ts"
import type { Here } from "../../shared/machine.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { entriesOf, momentOf, movedFrom } from "./entries.ts"
import { ruleOf, rulesOf, sameRules } from "./rules.ts"

const NOW = Date.parse("2026-12-17T11:00:00Z")

const api: Workspace = {
  id: "api",
  name: "api",
  path: "/work/api",
  kind: "git",
  remote: "git@gitlab.example.com:team/api.git",
  defaultBranch: "main",
  available: true,
  worktrees: DEFAULT_WORKTREE_POLICY,
  recipe: DEFAULT_WORKTREE_RECIPE,
  radar: DEFAULT_RADAR_POLICY,
  addedAt: 0,
}

const AT_NINE: ScheduleDocument["when"] = { _tag: "Days", days: ["mon"], at: ["09:00"] }

const digest: ScheduleDocument = {
  version: DOCUMENT_VERSION,
  label: "Weekly digest",
  when: AT_NINE,
  action: "script:weekly-digest",
  inputs: { since: "7 days" },
  workspace: { repo: "gitlab.example.com/team/api", name: "api" },
}

const onHere = (from: number | null = NOW): Here => ({ on: true, from, when: momentOf(AT_NINE) })

/** The entry of `name`, kept, with `document` and what this machine knows of it. */
const kept = (
  name: string,
  here: Here | null,
  document: ScheduleDocument = digest,
): ScheduleEntry => ({
  name,
  document,
  issues: [],
  digest: "d",
  file: `/p/schedules/${name}.json`,
  state: "kept",
  here,
})

const context = {
  workspaces: [api],
  anywhereOf: () => false,
  dryRunsOf: (kind: string) => kind === "script",
}

/** The rule the core keeps of `spec`, as `Rules.list` gives it. */
const savedOf = (spec: RuleSpec): Rule => {
  const { start: _, ...rest } = spec
  return {
    ...rest,
    owner: "schedules",
    since: 0,
    createdAt: 0,
    updatedAt: 0,
    allowed: { at: 1, saw: null },
  }
}

describe("the rule of a schedule", () => {
  it("launches its action at its moment, in the folder its hint finds, from when it may ring", () => {
    expect(
      ruleOf(kept("weekly-digest", onHere()), {
        workspaces: [api],
        anywhere: false,
        dryRuns: true,
      }),
    ).toEqual({
      id: "weekly-digest",
      name: "Weekly digest",
      enabled: true,
      start: "shadow",
      on: [],
      where: {},
      schedule: { when: AT_NINE, late: DEFAULT_LATE, notBefore: NOW },
      subject: { kind: "script", name: "weekly-digest" },
      inputs: { since: "7 days" },
      workspace: "api",
      editor: "/p/schedules/s/weekly-digest",
    })
  })

  it("starts as a dry run only when its kind can, else it asks first", () => {
    const session: ScheduleDocument = {
      ...digest,
      action: "session:new",
      inputs: { message: "summarize" },
    }
    const [script, asking] = rulesOf(
      [kept("a-digest", onHere()), kept("b-session", onHere(), session)],
      [],
      context,
    )
    expect([script?.start, asking?.start]).toEqual(["shadow", "ask"])
  })

  it("is none for a schedule never turned on here: a file that came with a pull makes no rule", () => {
    expect(rulesOf([kept("weekly-digest", null)], [], context)).toEqual([])
  })

  it("is disabled when turned off here, and when paused until I resume", () => {
    const off = rulesOf([kept("weekly-digest", { ...onHere(), on: false })], [], context)
    const paused = rulesOf([kept("weekly-digest", onHere(null))], [], context)
    expect(off.map((one) => one.enabled)).toEqual([false])
    expect(paused.map((one) => [one.enabled, one.schedule?.notBefore])).toEqual([
      [false, undefined],
    ])
  })

  it("rings from the end of a pause to come", () => {
    const later = NOW + 86_400_000
    const [rule] = rulesOf([kept("weekly-digest", onHere(later))], [], context)
    expect([rule?.enabled, rule?.schedule?.notBefore]).toEqual([true, later])
  })

  it("keeps its last rule, disabled, when its file is gone, unreadable or finds no folder", () => {
    const [made] = rulesOf([kept("weekly-digest", onHere())], [], context)
    if (made === undefined) throw new Error("no rule")
    const saved = [savedOf(made)]
    const gone: ScheduleEntry = {
      ...kept("weekly-digest", onHere()),
      document: null,
      digest: "",
      state: "gone",
    }
    const unreadable: ScheduleEntry = { ...gone, digest: "x", state: "unreadable" }
    const noFolder = kept("weekly-digest", onHere(), {
      ...digest,
      workspace: { repo: "gitlab.example.com/team/billing", name: "billing" },
    })
    for (const entry of [gone, unreadable, noFolder]) {
      const [rule] = rulesOf([entry], saved, context)
      expect(rule?.enabled).toBe(false)
      expect(rule?.schedule?.when).toEqual(AT_NINE)
      expect(rule?.start).toBeUndefined()
    }
    // Never turned on here, or with no rule to keep: nothing.
    expect(rulesOf([{ ...gone, here: null }], saved, context)).toEqual([])
    expect(rulesOf([gone], [], context)).toEqual([])
  })

  it("runs in the folder picked here when its hint finds none", () => {
    const elsewhere = kept(
      "weekly-digest",
      { ...onHere(), workspace: "api" },
      {
        ...digest,
        workspace: { repo: "gitlab.example.com/team/billing", name: "billing" },
      },
    )
    expect(rulesOf([elsewhere], [], context).map((one) => one.workspace)).toEqual(["api"])
  })

  it("names no workspace when its action needs none, and keeps none while the catalog lacks it", () => {
    const { workspace: _, ...document } = digest
    const entry = kept("weekly-digest", onHere(), document)
    expect(rulesOf([entry], [], context)).toEqual([])
    const [made] = rulesOf([entry], [], { ...context, anywhereOf: () => true })
    expect(made?.enabled).toBe(true)
    expect(made).not.toHaveProperty("workspace")
    // One its file still names is not given either: the core would refuse the launch.
    const [named] = rulesOf([kept("weekly-digest", onHere())], [], {
      ...context,
      anywhereOf: () => true,
    })
    expect(named).not.toHaveProperty("workspace")
    if (made === undefined) throw new Error("no rule")
    const [unread] = rulesOf([entry], [savedOf(made)], { ...context, anywhereOf: () => null })
    expect(unread).toMatchObject({ enabled: true })
    expect(unread).not.toHaveProperty("workspace")
  })

  it("comes in the order of the names, whatever the order of the files", () => {
    const names = ["c", "a", "b"].map((name) => kept(name, onHere()))
    expect(rulesOf(names, [], context).map((one) => one.id)).toEqual(["a", "b", "c"])
  })

  it("is the same as the one kept: nothing to replace", () => {
    const specs = rulesOf([kept("weekly-digest", onHere())], [], context)
    expect(sameRules(specs, specs.map(savedOf))).toBe(true)
    const paused = rulesOf([kept("weekly-digest", onHere(null))], [], context)
    expect(sameRules(paused, paused.map(savedOf))).toBe(true)
    expect(sameRules(paused, specs.map(savedOf))).toBe(false)
  })
})

describe("what this machine knows", () => {
  it("lists the files with what it knows, and what it knows whose file is gone", () => {
    const entries = entriesOf(
      [kept("weekly-digest", null), kept("audit", null)],
      { "weekly-digest": onHere(), nightly: onHere() },
      "/p/schedules",
    )
    expect(entries.map((one) => [one.name, one.state, one.here !== null])).toEqual([
      ["audit", "kept", false],
      ["nightly", "gone", true],
      ["weekly-digest", "kept", true],
    ])
  })

  it("moves from to now when the moment changed, and keeps a pause in progress", () => {
    const morning: ScheduleDocument = { ...digest, when: { ...AT_NINE, at: ["08:00"] } }
    const since = NOW - 86_400_000
    const known = {
      moved: onHere(since),
      paused: onHere(null),
      pausedLater: onHere(NOW + 3_600_000),
      same: onHere(since),
    }
    const files = [
      kept("moved", null, morning),
      kept("paused", null, morning),
      kept("pausedLater", null, morning),
      kept("same", null),
    ]
    const after = movedFrom(known, files, NOW)
    expect(after.moved).toEqual({ on: true, from: NOW, when: momentOf(morning.when) })
    expect(after.paused).toEqual({ on: true, from: null, when: momentOf(morning.when) })
    expect(after.pausedLater?.from).toBe(NOW + 3_600_000)
    expect(after.same).toBe(known.same)
    expect(movedFrom(known, [kept("same", null)], NOW)).toBe(known)
  })
})
