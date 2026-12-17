import {
  type Firing,
  type FiringStatus,
  literal,
  type Rule,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  type ConditionWording,
  conditionLinesOf,
  firingRulesOf,
  firingsOfRule,
  firingTargetsOf,
  historyOf,
  isDismissable,
  isUnknownRule,
  lastFiringsOf,
  pluginEditorOf,
  ruleConditionsOf,
  rulesByOwner,
  targetLabelsOf,
  waitingCountOf,
  waitingOf,
} from "./rules.ts"

const rule = (id: string, more: Partial<Rule> = {}): Rule => ({
  id,
  name: id,
  enabled: true,
  on: ["forge.merge_request.pipelineFailed"],
  where: {},
  subject: { kind: "agent", name: "fix-ci" },
  inputs: {},
  mode: "queue",
  owner: "core",
  since: 1,
  createdAt: 1,
  updatedAt: 1,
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
  mode: "queue",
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
    firing("e4", "queued", 40),
    firing("e3", "launched", 30, { run: "r3", settledAt: 35 }),
    firing("e2", "queued", 20, { owner: "forge", rule: "watch", ruleName: "Watch" }),
    firing("e1", "skipped", 10, { settledAt: 50 }),
  ]

  it("puts what waits for me the oldest first, and the rest the latest settled first", () => {
    expect(waitingOf(firings).map((one) => one.id)).toEqual(["e2", "e4"])
    expect(waitingCountOf(firings)).toBe(2)
    expect(historyOf(firings).map((one) => one.id)).toEqual(["e1", "e3"])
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

  it("dismisses here only what waits of my own rules", () => {
    expect(firings.map(isDismissable)).toEqual([true, false, false, false])
  })
})

describe("the targets of the firings", () => {
  const mergeRequest = (id: string) => ({ kind: "gitlab.merge_request", id })

  it("lists each target once, in the order the firings come", () => {
    const targets = firingTargetsOf([
      firing("a", "queued", 1, { target: mergeRequest("1042") }),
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
