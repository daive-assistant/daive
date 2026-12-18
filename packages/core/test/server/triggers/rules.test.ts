import {
  type Firing,
  type Grant,
  isTextKey,
  literal,
  ME_GRANT,
  type Need,
  type Rule,
  type RuleSpec,
  type Text,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { startedAlone } from "../../../src/server/runs/index.ts"
import {
  AUTOMATION_CHANGED_KIND,
  automationNoticeKey,
  changedNoticeKey,
  changedNoticeOf,
  standingChanges,
  waitingByRule,
  waitingChanges,
  waitingNoticeOf,
} from "../../../src/server/triggers/domain/notices.ts"
import {
  allowedRule,
  dismissedFirings,
  heldBackOf,
  launchedAlone,
  launchedFor,
  launchedOn,
  orphanedFirings,
  prunedFirings,
  recoveredFirings,
  replacedRules,
  savedRuleOf,
  settledAfter,
  stampedFirings,
  withEditorChecked,
} from "../../../src/server/triggers/domain/rules.ts"

const keyOf = (text: Text | null | undefined) =>
  text !== null && text !== undefined && isTextKey(text) ? text.key : null

const DAY = 24 * 60 * 60_000
const NOW = Date.UTC(2026, 11, 14, 12)
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10)
const REVIEW = { kind: "agent", name: "review" } as const

const spec = (patch: Partial<RuleSpec> = {}): RuleSpec => ({
  id: "m1",
  name: "Review asked",
  enabled: true,
  on: ["acme.thing.toReview"],
  where: {},
  subject: REVIEW,
  inputs: {},
  ...patch,
})

const rule: Rule = {
  ...spec(),
  owner: "acme",
  since: 0,
  createdAt: 0,
  updatedAt: 0,
  allowed: null,
}

const firing = (n: number, patch: Partial<Firing> = {}): Firing => ({
  id: `acme/m1@ev-${n}`,
  owner: "acme",
  rule: "m1",
  ruleName: "Review asked",
  event: { id: `ev-${n}`, name: "acme.thing.toReview", at: NOW - n },
  target: null,
  root: "run-1",
  depth: 1,
  subject: REVIEW,
  mode: "alone",
  status: "launched",
  run: `run-${n}`,
  note: null,
  at: NOW - n,
  settledAt: NOW - n,
  ...patch,
})

describe("a rule saved", () => {
  it("fires only from when it is new, enabled again or given another event", () => {
    const first = savedRuleOf(undefined, spec(), "acme", 100)
    assert.deepStrictEqual([first.since, first.createdAt, first.updatedAt], [100, 100, 100])
    // Renamed: when it fires does not change.
    const renamed = savedRuleOf(first, spec({ name: "Other" }), "acme", 200)
    assert.deepStrictEqual([renamed.since, renamed.updatedAt], [100, 200])
    // Saved as it was: nothing changes, not even when it was updated.
    assert.strictEqual(savedRuleOf(renamed, spec({ name: "Other" }), "acme", 300).updatedAt, 200)
    const off = savedRuleOf(first, spec({ enabled: false }), "acme", 400)
    assert.strictEqual(off.since, 100)
    assert.strictEqual(savedRuleOf(off, spec(), "acme", 500).since, 500)
    const more = savedRuleOf(
      first,
      spec({ on: ["acme.thing.toReview", "core.run.failed"] }),
      "acme",
      600,
    )
    assert.strictEqual(more.since, 600)
    // An event given twice is kept once.
    const twice = savedRuleOf(
      undefined,
      spec({ on: ["core.run.failed", "core.run.failed"] }),
      "acme",
      0,
    )
    assert.deepStrictEqual(twice.on, ["core.run.failed"])
  })

  it("keeps my yes as it was, and never takes one from whoever saves it", () => {
    const allowed = { at: 50, saw: null }
    const mine = savedRuleOf({ ...rule, allowed }, spec({ name: "Other" }), "acme", 100)
    assert.deepStrictEqual(mine.allowed, allowed)
    // A yes, or an old mode, slipped in what is saved is never kept.
    const slipped = { ...spec(), allowed, mode: "auto" } as RuleSpec
    const fresh = savedRuleOf(undefined, slipped, "acme", 100)
    assert.isNull(fresh.allowed)
    assert.notProperty(fresh, "mode")
    assert.isNull(savedRuleOf(rule, slipped, "acme", 100).allowed)
    // Replaced as they were, its rules keep my yes; a rule removed and saved again asks first.
    const [kept] = replacedRules([{ ...rule, allowed }], "acme", [spec()], NOW)
    assert.deepStrictEqual(kept?.allowed, allowed)
    assert.isNull(replacedRules([], "acme", [spec()], NOW)[0]?.allowed)
  })

  it("gives my yes to one rule of one owner only", () => {
    const other: Rule = { ...rule, owner: "core" }
    const allowed = { at: 1, saw: null }
    const next = allowedRule([rule, other], "acme", "m1", allowed)
    assert.deepStrictEqual(
      next.map((one) => one.allowed),
      [allowed, null],
    )
  })

  it("keeps its editor only when it is a page of Daive", () => {
    assert.strictEqual(
      withEditorChecked(spec({ editor: "/p/acme/rules/m1" })).editor,
      "/p/acme/rules/m1",
    )
    for (const elsewhere of ["https://example.invalid/m1", "//example.invalid/m1", "/a\nb"]) {
      assert.notProperty(withEditorChecked(spec({ editor: elsewhere })), "editor")
    }
  })

  it("replaces only its owner's rules", () => {
    const other: Rule = { ...rule, owner: "core", id: "c1" }
    const next = replacedRules([rule, other], "acme", [spec({ id: "m2" })], NOW)
    assert.deepStrictEqual(
      next.map((one) => `${one.owner}/${one.id}`),
      ["core/c1", "acme/m2"],
    )
  })
})

describe("the caps of a rule", () => {
  it("count what it started alone, never what I ran at my go-ahead", () => {
    const firings = [firing(1), firing(2, { released: true }), firing(3, { status: "queued" })]
    assert.strictEqual(launchedOn(firings, rule, dayOf(NOW), dayOf), 1)
    assert.strictEqual(launchedFor(firings, rule, "run-1"), 1)
  })

  it("of the runs at once count the runs started alone, under way, never a step nor mine", () => {
    const grant = (behind: Grant["behind"]): Grant => ({ ...ME_GRANT, behind, gesture: false })
    const runs = [
      { status: "running" as const, parent: null, grant: grant("rule") },
      { status: "waiting" as const, parent: null, grant: grant("nobody") },
      { status: "succeeded" as const, parent: null, grant: grant("rule") },
      { status: "running" as const, parent: "run-1", grant: grant("rule") },
      { status: "running" as const, parent: null, grant: ME_GRANT },
    ]
    assert.strictEqual(launchedAlone(runs, startedAlone), 2)
  })
})

describe("the firings kept", () => {
  it("keep every firing that waits for me within the days kept, past the count", () => {
    const many = Array.from({ length: 1005 }, (_, n) => firing(n + 1, { status: "skipped" }))
    const waiting = firing(2000, { status: "queued" })
    const old = firing(31 * DAY, { status: "queued" })
    const kept = prunedFirings([...many, waiting, old], NOW)
    assert.strictEqual(kept.filter((one) => one.status === "skipped").length, 1000)
    assert.isTrue(kept.some((one) => one.id === waiting.id))
    assert.isFalse(kept.some((one) => one.id === old.id))
  })
})

describe("the caps, past a flood of other firings", () => {
  it("still count every launch alone of the last two days, never dropped for the count", () => {
    // Launched alone early in the day, then 1,500 events skipped (the same action busy).
    const alone = [firing(50_000), firing(60_000, { root: "run-9" })]
    const flood = Array.from({ length: 1500 }, (_, n) => firing(n + 1, { status: "skipped" }))
    const kept = prunedFirings([...flood, ...alone], NOW)
    assert.strictEqual(launchedOn(kept, rule, dayOf(NOW), dayOf), 2)
    assert.strictEqual(launchedFor(kept, rule, "run-9"), 1)
    assert.strictEqual(kept.filter((one) => one.status === "skipped").length, 1000)
    // Older than two days, a launch alone is history like any other.
    const older = prunedFirings([...flood, firing(3 * DAY)], NOW)
    assert.isFalse(older.some((one) => one.id === firing(3 * DAY).id))
  })
})

describe("a firing settling", () => {
  it("gets its own moment, after the last one's, so that its owner misses none", () => {
    const before = [firing(1, { status: "queued", settledAt: NOW })]
    const next = [
      firing(2, { status: "skipped", settledAt: NOW }),
      firing(3, { status: "launched", settledAt: NOW }),
      ...before,
    ]
    const stamped = stampedFirings(before, next, NOW)
    assert.deepStrictEqual(
      stamped.map((one) => one.settledAt),
      [NOW + 1, NOW + 2, NOW],
    )
    // What its owner read up to the first one still gives the second.
    const read = settledAfter(stamped, "acme", NOW + 1)
    assert.deepStrictEqual(
      read.map((one) => one.id),
      [firing(3).id],
    )
    // A launch under way has not settled.
    const launching = firing(4, { status: "launching", settledAt: NOW })
    assert.strictEqual(stampedFirings(stamped, [launching, ...stamped], NOW)[0], launching)
  })

  it("is dismissed only while it waits, and only its owner's", () => {
    const waiting = firing(1, { status: "queued" })
    const other = firing(2, { status: "queued", owner: "loops" })
    const launched = firing(3)
    const after = dismissedFirings(
      [waiting, other, launched],
      "acme",
      [waiting.id, other.id, launched.id],
      NOW,
    )
    assert.strictEqual(after[0]?.status, "skipped")
    assert.strictEqual(keyOf(after[0]?.note), "core.triggers.note.dismissed")
    assert.strictEqual(after[1], other)
    assert.strictEqual(after[2], launched)
  })

  it("that waits for a rule gone is found, its owner's only", () => {
    const gone = firing(1, { status: "queued", rule: "gone" })
    const kept = firing(2, { status: "queued" })
    const theirs = firing(3, { status: "queued", owner: "loops", rule: "gone" })
    assert.deepStrictEqual(orphanedFirings([gone, kept, theirs], "acme", [rule]), [gone.id])
  })
})

describe("a launch a stop of Daive cut", () => {
  it("is launched when its run was made, else waits for me, the core's rules too", () => {
    const made = firing(1, { status: "launching", run: null })
    const lost = firing(2, { status: "launching", run: null, released: true })
    const core = firing(3, { status: "launching", run: null, owner: "core" })
    const after = recoveredFirings(
      [made, lost, core],
      new Map([
        [made.id, "run-made"],
        [lost.id, null],
      ]),
      NOW,
    )
    assert.strictEqual(after[0]?.status, "launched")
    assert.strictEqual(after[0]?.run, "run-made")
    assert.strictEqual(after[1]?.status, "queued")
    assert.isUndefined(after[1]?.released)
    assert.strictEqual(keyOf(after[1]?.note), "core.triggers.note.interrupted")
    assert.strictEqual(after[2]?.status, "queued")
  })
})

describe("why a launch alone did not start", () => {
  it("says what its plan needs, else the launch's own sentence", () => {
    const of = (needs: ReadonlyArray<Need>) => keyOf(heldBackOf({ needs, message: literal("no") }))
    assert.strictEqual(
      of([{ _tag: "Workspace", options: [], linked: [] }]),
      "core.triggers.note.workspace",
    )
    assert.strictEqual(
      of([{ _tag: "Input", name: "body", issue: null }]),
      "core.triggers.note.input",
    )
    assert.strictEqual(
      of([
        { _tag: "TargetGone", target: { kind: "acme.thing", id: "1" }, reason: literal("gone") },
      ]),
      "core.triggers.note.targetGone",
    )
    assert.strictEqual(of([{ _tag: "Issues", issues: [] }]), "core.triggers.note.issues")
    assert.deepStrictEqual(
      heldBackOf({ needs: [{ _tag: "Changed" }], message: literal("no") }),
      literal("no"),
    )
  })
})

describe("the notice that an automation waits", () => {
  it("is one per rule, told again when more wait, read once none does", () => {
    const waiting = [
      firing(1, { status: "queued", ruleName: "Newest name" }),
      firing(2, { status: "queued" }),
      firing(3, { status: "queued", owner: "core", rule: "c1", ruleName: "Mine" }),
      firing(4),
    ]
    const by = waitingByRule(waiting)
    assert.deepStrictEqual(Object.fromEntries(by), {
      "acme/m1": { count: 2, name: "Newest name" },
      "core/c1": { count: 1, name: "Mine" },
    })
    const fewer = waitingByRule(waiting.slice(1, 2))
    assert.deepStrictEqual(waitingChanges(by, fewer), { grew: [], emptied: ["core/c1"] })
    assert.deepStrictEqual(
      waitingChanges(fewer, by).grew.map(([key]) => key),
      ["acme/m1", "core/c1"],
    )
    const notice = waitingNoticeOf("acme/m1", { count: 2, name: "Newest name" })
    assert.deepStrictEqual(
      [notice.kind, notice.key, notice.href, keyOf(notice.title)],
      [
        "automation.waiting",
        automationNoticeKey("acme/m1"),
        "/automations",
        "core.triggers.notice.waiting",
      ],
    )
  })
})

describe("the notice that a rule no longer starts alone", () => {
  const view = (entries: ReadonlyArray<readonly [string, string]>) =>
    new Map(
      entries.map(([rule, standing]) => [
        rule,
        { standing: standing as "alone" | "ask" | "changed" | "unknown", name: `Name ${rule}` },
      ]),
    )

  it("tells a rule that started alone and changed, never one first seen changed", () => {
    const first = standingChanges(
      new Map(),
      view([
        ["a", "alone"],
        ["b", "changed"],
        ["c", "unknown"],
      ]),
    )
    assert.deepStrictEqual(first.changed, [])
    // First known alone or asking: what an earlier start of Daive said is read.
    assert.deepStrictEqual(first.ended, ["a"])
    const next = standingChanges(
      first.told,
      view([
        ["a", "changed"],
        ["b", "changed"],
        ["c", "changed"],
      ]),
    )
    assert.deepStrictEqual(next.changed, [["a", "Name a"]])
    assert.deepStrictEqual(next.ended, [])
  })

  it("keeps the last standing known while its action is unknown", () => {
    const base = standingChanges(new Map(), view([["a", "alone"]])).told
    const away = standingChanges(base, view([["a", "unknown"]]))
    assert.deepStrictEqual([away.changed, away.ended], [[], []])
    const back = standingChanges(away.told, view([["a", "changed"]]))
    assert.deepStrictEqual(back.changed, [["a", "Name a"]])
  })

  it("is read once the rule starts alone again, asks first, or is gone", () => {
    const changed = standingChanges(
      standingChanges(
        new Map(),
        view([
          ["a", "alone"],
          ["b", "alone"],
          ["c", "alone"],
        ]),
      ).told,
      view([
        ["a", "changed"],
        ["b", "changed"],
        ["c", "changed"],
      ]),
    ).told
    const after = standingChanges(
      changed,
      view([
        ["a", "alone"],
        ["b", "ask"],
      ]),
    )
    assert.deepStrictEqual(after.ended, ["a", "b", "c"])
    // Asking first after starting alone: no notice was there.
    assert.deepStrictEqual(standingChanges(after.told, view([["a", "ask"]])).ended, [])
  })

  it("names the rule and leads to it", () => {
    const notice = changedNoticeOf("core/fix-ci", "Fix red pipelines")
    assert.deepStrictEqual(
      [notice.kind, notice.key, notice.href, notice.level, keyOf(notice.title), keyOf(notice.body)],
      [
        AUTOMATION_CHANGED_KIND,
        changedNoticeKey("core/fix-ci"),
        "/automations?rule=core%2Ffix-ci",
        "attention",
        "core.notifications.notice.changed.title",
        "core.notifications.notice.changed.body",
      ],
    )
  })
})
