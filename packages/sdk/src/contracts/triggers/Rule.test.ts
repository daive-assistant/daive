import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { CatalogRegistry, copyIssues } from "../../i18n/index.ts"
import type { DaiveEvent } from "../events/Event.ts"
import { coreCatalogs } from "../index.ts"
import { TriggersMessages } from "./messages.ts"
import {
  CLOCK_DUE_EVENT,
  CORE_RULES_OWNER,
  DEFAULT_RULE_MODE,
  Firing,
  firingIdOf,
  type Rule,
  RuleSpec,
  ruleKeyOf,
  ruleMatches,
  wouldMatch,
} from "./Rule.ts"
import { TriggerRpcs } from "./TriggerRpcs.ts"

const FAILED = "forge.merge_request.pipelineFailed"

const rule = (more: Partial<Rule> = {}): Rule => ({
  id: "fix-ci",
  name: "Fix the pipeline",
  enabled: true,
  on: [FAILED],
  where: {},
  subject: { kind: "agent", name: "fix-ci" },
  inputs: {},
  owner: CORE_RULES_OWNER,
  since: 100,
  createdAt: 100,
  updatedAt: 100,
  allowed: null,
  ...more,
})

const event = (more: Partial<DaiveEvent> = {}): DaiveEvent => ({
  id: "e1",
  name: FAILED,
  at: 200,
  source: { owner: "forge" },
  data: { pipeline: "failed", mine: true },
  trust: "own",
  entity: { kind: "forge.merge_request", id: "42" },
  ...more,
})

describe("ruleMatches", () => {
  it("fires a rule that starts at a time on its own due times alone", () => {
    const daily = rule({
      on: [],
      workspace: "api",
      schedule: {
        when: { _tag: "Days", days: ["mon"], at: ["09:00"] },
        late: { run: "once", within: 720 },
      },
    })
    const due = event({
      name: CLOCK_DUE_EVENT,
      source: { owner: "core" },
      data: { rule: "core/fix-ci", dueAt: 200, run: true },
    })
    assert.isTrue(ruleMatches(daily, due))
    assert.isFalse(ruleMatches(daily, { ...due, data: { rule: "core/other" } }))
    assert.isFalse(ruleMatches({ ...daily, enabled: false }, due))
    assert.isFalse(ruleMatches(daily, { ...due, at: 99 }))
    assert.isFalse(ruleMatches(daily, event()))
    // A rule on events never fires on a due time, even one that names it.
    assert.isFalse(ruleMatches(rule({ on: [CLOCK_DUE_EVENT] }), due))
  })

  it("fires an enabled rule on one of its events, from its since", () => {
    assert.isTrue(ruleMatches(rule(), event()))
    assert.isTrue(ruleMatches(rule(), event({ at: 100 })))
    assert.isFalse(ruleMatches(rule({ enabled: false }), event()))
    assert.isFalse(ruleMatches(rule(), event({ name: "forge.merge_request.merged" })))
    // What happened before the rule was saved is not its.
    assert.isFalse(ruleMatches(rule(), event({ at: 99 })))
  })

  it("holds the event's data to its conditions, by equality", () => {
    assert.isTrue(ruleMatches(rule({ where: { pipeline: "failed", mine: true } }), event()))
    assert.isFalse(ruleMatches(rule({ where: { pipeline: "success" } }), event()))
    // A field the event does not carry is not equal to anything.
    assert.isFalse(ruleMatches(rule({ where: { branch: "main" } }), event()))
  })

  it("holds one event's name to conditions of its own, with those of every event", () => {
    const both = rule({
      on: [FAILED, "core.run.failed"],
      where: { mine: true },
      whereOn: { [FAILED]: { pipeline: "failed" }, "core.run.failed": { actionKind: "agent" } },
    })
    assert.isTrue(ruleMatches(both, event()))
    assert.isFalse(ruleMatches(both, event({ data: { pipeline: "canceled", mine: true } })))
    assert.isFalse(ruleMatches(both, event({ data: { pipeline: "failed", mine: false } })))
    const failedRun = event({ name: "core.run.failed", data: { actionKind: "agent", mine: true } })
    assert.isTrue(ruleMatches(both, failedRun))
  })

  it("never fires on what Daive itself made happen", () => {
    assert.isFalse(ruleMatches(rule(), event({ scope: { byDaive: true } })))
    // A run's own event is news: only the write read back from the service is not.
    assert.isTrue(ruleMatches(rule(), event({ scope: { run: "r1", root: "r1" } })))
  })

  it("would match, as a rule I write, whether it is enabled and whenever it was saved", () => {
    assert.isTrue(wouldMatch(rule({ enabled: false, since: 500 }), event({ at: 100 })))
    assert.isFalse(wouldMatch(rule(), event({ scope: { byDaive: true } })))
    assert.isFalse(wouldMatch(rule(), event({ scope: { shadow: true } })))
    assert.isFalse(wouldMatch(rule({ where: { pipeline: "success" } }), event()))
  })
})

describe("rules and firings", () => {
  it("names a rule across owners and its firing once per event", () => {
    assert.strictEqual(ruleKeyOf(rule()), "core/fix-ci")
    assert.strictEqual(firingIdOf(rule({ owner: "forge" }), "e1"), "forge/fix-ci@e1")
  })

  it("asks first by default", () => {
    assert.strictEqual(DEFAULT_RULE_MODE, "ask")
  })

  it("takes a rule's id of words and dashes only, and events that are names", () => {
    const { owner: _o, since: _s, createdAt: _c, updatedAt: _u, allowed: _a, ...spec } = rule()
    const decodes = Schema.is(RuleSpec)
    assert.isTrue(decodes(spec))
    for (const id of ["", "../x", "a b", "-a", "a".repeat(65)]) {
      assert.isFalse(decodes({ ...spec, id }), id)
    }
    assert.isFalse(decodes({ ...spec, on: ["Not a name"] }))
    assert.isFalse(decodes({ ...spec, enabled: "always" }))
  })

  it("keeps a firing launched or skipped, never one that waits: its run waits in the queue", () => {
    const firing = (status: Firing["status"]): Firing => ({
      id: firingIdOf(rule(), "e1"),
      owner: CORE_RULES_OWNER,
      rule: "fix-ci",
      ruleName: "Fix the pipeline",
      event: { id: "e1", name: FAILED, at: 200 },
      target: { kind: "forge.merge_request", id: "42" },
      root: null,
      depth: 1,
      subject: { kind: "agent", name: "fix-ci" },
      mode: "ask",
      status,
      run: null,
      note: null,
      at: 200,
      settledAt: 200,
    })
    for (const status of ["launching", "launched", "skipped"] as const) {
      assert.isTrue(Schema.is(Firing)(firing(status)), status)
    }
    assert.isFalse(Schema.is(Firing)({ ...firing("launched"), status: "queued" }))
  })

  it("serves the rules of the core beside the firings", () => {
    assert.deepStrictEqual(
      [...TriggerRpcs.requests.keys()],
      [
        "WatchAutomations",
        "WatchFirings",
        "SaveRule",
        "AllowAlone",
        "AskFirst",
        "DeleteRule",
        "ListDryRuns",
        "SeenDryRuns",
        "DryRunRule",
        "ListBacktest",
        "DryRunOn",
      ],
    )
  })
})

describe("the catalog of the firing engine", () => {
  it("follows the copy rules and is the core's", () => {
    assert.deepStrictEqual(copyIssues(TriggersMessages), [])
    assert.include(coreCatalogs, TriggersMessages)
  })

  it("says each cap with its count, one or many", () => {
    const unknown: Array<string> = []
    const registry = new CatalogRegistry({ warn: (message) => unknown.push(message) })
    for (const catalog of coreCatalogs) registry.register(catalog)
    const said = (count: number) =>
      registry.render(TriggersMessages.text("note.atOnce", { count }), "en")
    assert.include(said(1), "1 run launched alone is")
    assert.include(said(3), "3 runs launched alone are")
    assert.include(
      registry.render(TriggersMessages.text("note.capReached", { count: 10 }), "en"),
      "started 10 runs today",
    )
    assert.include(
      registry.render(TriggersMessages.text("note.asks", { rule: "Fix CI" }), "en"),
      "The automation “Fix CI” asks first.",
    )
    assert.deepStrictEqual(unknown, [])
  })
})

describe("a rule that gathers its events", () => {
  const { owner: _o, since: _s, createdAt: _c, updatedAt: _u, allowed: _a, ...spec } = rule()
  const reads = (more: Partial<RuleSpec>) => Schema.is(RuleSpec)({ ...spec, ...more })

  it("waits from 10 seconds to 1 hour, its quiet never longer than its wait", () => {
    assert.isTrue(reads({ gather: { quietMs: 10_000, atMostMs: 3_600_000 } }))
    assert.isTrue(reads({ gather: { quietMs: 60_000, atMostMs: 60_000 } }))
    assert.isFalse(reads({ gather: { quietMs: 9_999, atMostMs: 60_000 } }))
    assert.isFalse(reads({ gather: { quietMs: 10_000, atMostMs: 3_600_001 } }))
    assert.isFalse(reads({ gather: { quietMs: 60_000, atMostMs: 30_000 } }))
    assert.isFalse(reads({ gather: { quietMs: 10_000.5, atMostMs: 60_000 } }))
  })

  it("may have a cap of a day of its own, within the bounds of the common one", () => {
    assert.isTrue(reads({ perDay: 1 }) && reads({ perDay: 100 }))
    assert.isFalse(reads({ perDay: 0 }) || reads({ perDay: 101 }) || reads({ perDay: 1.5 }))
  })
})
