import {
  type Firing,
  type FiringStatus,
  type GateRun,
  literal,
  NO_CLAIMS,
  type Rule,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  approvalCountOf,
  type ConditionWording,
  conditionLinesOf,
  firingRulesOf,
  firingsOfRule,
  firingTargetsOf,
  historyOf,
  isUnknownRule,
  lastFiringsOf,
  needsLaunch,
  ownerGoneOf,
  pluginEditorOf,
  ruleConditionsOf,
  rulesByOwner,
  targetLabelsOf,
} from "./rules.ts"

const rule = (id: string, more: Partial<Rule> = {}): Rule => ({
  id,
  name: id,
  enabled: true,
  on: ["forge.merge_request.pipelineFailed"],
  where: {},
  subject: { kind: "agent", name: "fix-ci" },
  inputs: {},
  owner: "core",
  since: 1,
  createdAt: 1,
  updatedAt: 1,
  allowed: null,
  ...more,
})

const firing = (
  id: string,
  status: FiringStatus,
  at: number,
  more: Partial<Firing> = {},
): Firing => ({
  id,
  owner: "core",
  rule: "fix-ci",
  ruleName: "Fix CI",
  event: { id, name: "forge.merge_request.pipelineFailed", at },
  target: null,
  root: null,
  depth: 1,
  subject: { kind: "agent", name: "fix-ci" },
  mode: "ask",
  status,
  run: null,
  note: status === "skipped" ? literal("why") : null,
  at,
  settledAt: at,
  ...more,
})

describe("the rules of the Automations page", () => {
  it("lists mine and the plugins' apart, each by name", () => {
    const { mine, plugins } = rulesByOwner([
      rule("b"),
      rule("x", { owner: "forge", name: "Xylo" }),
      rule("a", { name: "" }),
      rule("c", { name: "B" }),
    ])
    expect(mine.map((one) => one.id)).toEqual(["a", "b", "c"])
    expect(plugins.map((one) => one.id)).toEqual(["x"])
  })

  it("links a plugin's rule to its editor only while its plugin is active", () => {
    const theirs = rule("x", { owner: "forge", editor: "/p/forge/rules/x" })
    expect(pluginEditorOf(theirs, new Set(["forge"]))).toBe("/p/forge/rules/x")
    expect(pluginEditorOf(theirs, new Set())).toBeUndefined()
    expect(pluginEditorOf(theirs, null)).toBeUndefined()
  })

  it("says a plugin's rule waits for its plugin when it is not active, never one of mine", () => {
    const theirs = rule("x", { owner: "forge" })
    expect(ownerGoneOf(theirs, new Set())).toBe(true)
    expect(ownerGoneOf(theirs, new Set(["forge"]))).toBe(false)
    expect(ownerGoneOf(theirs, null)).toBe(false)
    expect(ownerGoneOf(rule("y", { owner: "core" }), new Set())).toBe(false)
  })

  it("says each rule's conditions in words, those on every event first", () => {
    const words: ConditionWording = {
      value: (value) => (typeof value === "string" ? `“${value}”` : String(value)),
      condition: (field, value) => `${field} is ${value}`,
      all: (parts) => parts.join(" and "),
      always: (conditions) => `If ${conditions}`,
      on: (event, conditions) => `For ${event}, if ${conditions}`,
      event: (name) => name.split(".").at(-1) ?? name,
    }
    const groups = ruleConditionsOf(
      rule("a", {
        where: { mine: true },
        whereOn: {
          "forge.merge_request.pipelineFailed": { pipeline: "failed", attempts: 2 },
          "forge.other": { ignored: true },
        },
      }),
    )
    expect(conditionLinesOf(groups, words)).toEqual([
      "If mine is true",
      "For pipelineFailed, if pipeline is “failed” and attempts is 2",
    ])
  })
})

describe("the firings of the Automations page", () => {
  const firings = [
    firing("e4", "launched", 40, { run: "r4", settledAt: 41 }),
    firing("e3", "launched", 30, { run: "r3", settledAt: 35 }),
    firing("e2", "launching", 20, { owner: "forge", rule: "watch", ruleName: "Watch" }),
    firing("e1", "skipped", 10, { settledAt: 50 }),
  ]

  it("lists them the latest settled first", () => {
    expect(historyOf(firings).map((one) => one.id)).toEqual(["e1", "e4", "e3", "e2"])
  })

  it("keeps each rule's latest firing", () => {
    const last = lastFiringsOf(firings)
    expect(last.get("core/fix-ci")?.id).toBe("e4")
    expect(last.get("forge/watch")?.id).toBe("e2")
  })

  it("shows the firings of one rule, and names the rules they came of once each", () => {
    expect(firingsOfRule(firings, "forge/watch").map((one) => one.id)).toEqual(["e2"])
    expect(firingsOfRule(firings, null)).toHaveLength(4)
    expect(firingRulesOf(firings)).toEqual([
      { key: "core/fix-ci", name: "Fix CI" },
      { key: "forge/watch", name: "Watch" },
    ])
  })

  it("offers to open the launch only of what was skipped because its plan needs me", () => {
    const skipped = (key: string) =>
      firing("s", "skipped", 1, { note: { key: `core.triggers.note.${key}` } })
    expect(
      ["workspace", "input", "targetGone", "issues", "depth", "busy"].map((key) =>
        needsLaunch(skipped(key)),
      ),
    ).toEqual([true, true, true, true, false, false])
    expect(needsLaunch(firing("l", "launched", 1, { run: "r" }))).toBe(false)
  })
})

describe("the runs of the automations that wait for my go-ahead", () => {
  const run = (id: string, more: Partial<GateRun> = {}): GateRun => ({
    id,
    parent: null,
    kind: "agent",
    subject: "agent:review",
    status: "queued",
    createdAt: 1,
    startedAt: null,
    updatedAt: 1,
    alone: true,
    claims: NO_CLAIMS,
    hold: {
      since: 1,
      rank: 1,
      notBefore: null,
      approval: true,
      tries: 0,
      note: null,
      changes: [],
    },
    ...more,
  })

  it("count the roots started alone that wait for it in the queue, never mine nor a step", () => {
    const hold = run("x").hold
    const held = run("held", { hold: hold === null ? null : { ...hold, approval: false } })
    expect(
      approvalCountOf([
        run("a"),
        run("b"),
        held,
        run("mine", { alone: false }),
        run("step", { parent: "a" }),
        run("on", { status: "running" }),
      ]),
    ).toBe(2)
  })
})

describe("the targets of the firings", () => {
  const mergeRequest = (id: string) => ({ kind: "gitlab.merge_request", id })

  it("lists each target once, in the order the firings come", () => {
    const targets = firingTargetsOf([
      firing("a", "skipped", 1, { target: mergeRequest("1042") }),
      firing("b", "skipped", 2, { target: null }),
      firing("c", "launched", 3, { target: mergeRequest("7") }),
      firing("d", "launched", 4, { target: mergeRequest("1042") }),
    ])
    expect(targets).toEqual([mergeRequest("1042"), mergeRequest("7")])
  })

  it("labels the targets found, and leaves out those gone or without a label", () => {
    const found = (id: string, label: string): TargetLookup => ({
      _tag: "Found",
      snapshot: {
        ref: mergeRequest(id),
        label,
        title: "",
        url: null,
        href: null,
        stages: [],
        name: id,
        branch: null,
        values: {},
        workspace: { _tag: "Found", workspace: "api" },
        readAt: 0,
      },
    })
    const labels = targetLabelsOf([
      found("1042", "team/api!42"),
      found("7", "  "),
      { _tag: "Gone", ref: mergeRequest("8"), reason: literal("gone") },
    ])
    expect([...labels]).toEqual([["gitlab.merge_request:1042", "team/api!42"]])
  })
})

describe("a rule the page is asked for", () => {
  it("is unknown when no rule and no firing kept has its key", () => {
    const rules = [rule("fix-ci")]
    const firings = [firing("a", "launched", 1, { owner: "gitlab", rule: "old" })]
    expect(isUnknownRule("core/fix-ci", rules, firings)).toBe(false)
    expect(isUnknownRule("gitlab/old", rules, firings)).toBe(false)
    expect(isUnknownRule("core/missing", rules, firings)).toBe(true)
    expect(isUnknownRule("missing", [], [])).toBe(true)
  })
})
