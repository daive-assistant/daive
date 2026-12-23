import {
  aloneSightOf,
  type Firing,
  type Hold,
  isTextKey,
  type LaunchedBy,
  literal,
  type Need,
  type Rule,
  type RuleSpec,
  type RunStatus,
  standingOf,
  type Text,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  AUTOMATION_CHANGED_KIND,
  AUTOMATION_DRY_RUNS_KIND,
  changedNoticeKey,
  changedNoticeOf,
  dryRunsChanges,
  dryRunsNoticeOf,
  standingChanges,
} from "../../../src/server/triggers/domain/notices.ts"
import {
  allowedRule,
  dryRunsDue,
  dryRunsOfRule,
  dueOf,
  fellBackRunOf,
  heldBackOf,
  isQueuedOfOwner,
  launchedFor,
  launchedOn,
  orphanedRuns,
  prunedFirings,
  replacedCountOf,
  replacedRules,
  ruleRunsBefore,
  savedRuleOf,
  settledAfter,
  stampedFirings,
  triggeredOn,
  unseenDryRuns,
  waitingOfRule,
  withEditorChecked,
  withFellBack,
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

  it("keeps that it is quiet only when it is, which my yes does not hold", () => {
    const quiet = savedRuleOf(rule, spec({ quiet: true }), "acme", 100)
    assert.deepStrictEqual([quiet.quiet, quiet.updatedAt], [true, 100])
    assert.strictEqual(savedRuleOf(quiet, spec({ quiet: true }), "acme", 200).updatedAt, 100)
    assert.notProperty(savedRuleOf(quiet, spec({ quiet: false }), "acme", 200), "quiet")
    const action = { digest: "d" }
    const saw = aloneSightOf(rule, action)
    assert.strictEqual(standingOf({ at: 1, saw }, aloneSightOf(quiet, action)), "alone")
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

/** A run as the guardrails read it. */
const run = (
  id: string,
  by: LaunchedBy,
  status: RunStatus,
  patch: {
    readonly startedAt?: number | null
    readonly hold?: Hold | null
    readonly behind?: string
    readonly createdAt?: number
  } = {},
) => ({
  id,
  launchedBy: by,
  status,
  createdAt: patch.createdAt ?? NOW,
  startedAt: patch.startedAt === undefined ? null : patch.startedAt,
  hold: patch.hold ?? null,
  grant: { behind: patch.behind ?? "nobody" },
})

const HOLD: Hold = {
  since: NOW,
  rank: NOW,
  notBefore: null,
  approval: false,
  tries: 0,
  note: null,
  changes: [],
}

describe("the caps of a rule", () => {
  it("count what it started alone, never what waits for my go-ahead nor what I ran at it", () => {
    const firings = [
      firing(1),
      firing(2, { released: true }),
      firing(3, { mode: "ask" }),
      firing(4, { status: "skipped" }),
    ]
    assert.strictEqual(launchedOn(firings, rule, dayOf(NOW), dayOf), 1)
    assert.strictEqual(launchedFor(firings, rule, "run-1"), 1)
  })

  it("of a trigger's day count what it started alone or will, never what waits for me", () => {
    const trigger: LaunchedBy = { _tag: "Trigger", trigger: "acme/nightly" }
    const runs = [
      run("a", trigger, "succeeded", { startedAt: NOW }),
      run("b", trigger, "queued", { hold: HOLD }),
      run("c", trigger, "queued", { hold: { ...HOLD, approval: true } }),
      // Removed before it started; approved by me; another trigger's; yesterday's.
      run("d", trigger, "cancelled"),
      run("e", trigger, "running", { startedAt: NOW, behind: "me" }),
      run("f", { _tag: "Trigger", trigger: "acme/weekly" }, "running", { startedAt: NOW }),
      run("g", trigger, "succeeded", { startedAt: NOW - DAY, createdAt: NOW - DAY }),
    ]
    assert.strictEqual(triggeredOn(runs, "acme/nightly", dayOf(NOW), dayOf), 2)
  })

  it("of the runs that wait count a rule's in the queue only", () => {
    const of = (rule: string): LaunchedBy => ({ _tag: "Rule", rule, event: "e", depth: 1 })
    const runs = [
      run("a", of("acme/m1"), "queued"),
      run("b", of("acme/m1"), "queued", { hold: { ...HOLD, approval: true } }),
      run("c", of("acme/m1"), "running"),
      run("d", of("acme/m2"), "queued"),
    ]
    assert.strictEqual(waitingOfRule(runs, "acme/m1"), 2)
  })
})

describe("the runs a rule left in the queue", () => {
  const of = (rule: string): LaunchedBy => ({ _tag: "Rule", rule, event: "e", depth: 1 })
  const runs = [
    run("gone", of("acme/gone"), "queued"),
    run("kept", of("acme/m1"), "queued"),
    run("ran", of("acme/gone"), "succeeded"),
    run("theirs", of("loops/gone"), "queued"),
    run("mine", { _tag: "Me" }, "queued"),
  ]

  it("are found when their rule is gone, its owner's only", () => {
    assert.deepStrictEqual(orphanedRuns(runs, "acme", [rule]), ["gone"])
  })

  it("are its owner's to withdraw while they wait", () => {
    assert.deepStrictEqual(
      runs.map((one) => isQueuedOfOwner(one, "acme")),
      [true, true, false, false, false],
    )
  })
})

describe("the firings kept", () => {
  it("keep the newest within the days kept, past the count", () => {
    const many = Array.from({ length: 1005 }, (_, n) => firing(n + 1, { status: "skipped" }))
    const old = firing(31 * DAY, { status: "skipped" })
    const kept = prunedFirings([...many, old], NOW)
    assert.strictEqual(kept.filter((one) => one.status === "skipped").length, 1000)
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
    const before = [firing(1, { status: "skipped", settledAt: NOW })]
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
})

describe("why a rule's launch was skipped", () => {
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
    assert.strictEqual(
      of([{ _tag: "NotOffered", kind: "forge.issue", only: ["web"] }]),
      "core.triggers.note.elsewhere",
    )
    assert.deepStrictEqual(
      heldBackOf({ needs: [{ _tag: "Changed" }], message: literal("no") }),
      literal("no"),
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

describe("a rule that starts at a time", () => {
  const at9 = {
    when: { _tag: "Days", days: ["mon"], at: ["09:00"] },
    late: { run: "once", within: 720 },
  } as const
  const daily = spec({ workspace: "api", schedule: at9 })

  it("fires on no event, and starts again from now when its time changes", () => {
    const first = savedRuleOf(undefined, { ...daily, where: { a: "b" } }, "acme", 100)
    assert.deepStrictEqual([first.on, first.where, first.since], [[], {}, 100])
    // Late policy changed: what was already due stays due.
    const later = savedRuleOf(
      first,
      { ...daily, schedule: { when: at9.when, late: { run: "skip", within: null } } },
      "acme",
      200,
    )
    assert.strictEqual(later.since, 100)
    const moved = savedRuleOf(
      later,
      {
        ...daily,
        schedule: { ...at9, when: { _tag: "Cron", expression: "0 10 * * 1" } },
      },
      "acme",
      300,
    )
    assert.strictEqual(moved.since, 300)
    // From events to a time: from now.
    const events = savedRuleOf(undefined, spec(), "acme", 100)
    assert.strictEqual(savedRuleOf(events, daily, "acme", 400).since, 400)
  })

  it("finds its runs before: those waiting for me are replaced, one under way skips", () => {
    const by: LaunchedBy = { _tag: "Rule", rule: "acme/m1", event: "e", depth: 1, name: "R" }
    const other: LaunchedBy = { ...by, rule: "acme/other" }
    const asking = { ...HOLD, approval: true }
    assert.deepStrictEqual(
      ruleRunsBefore(
        [
          run("a", by, "queued", { hold: asking }),
          run("b", by, "succeeded"),
          run("c", other, "running", { startedAt: NOW }),
          run("d", by, "queued", { hold: asking }),
        ],
        "acme/m1",
      ),
      { waitingForMe: ["a", "d"], underWay: null },
    )
    assert.deepStrictEqual(
      ruleRunsBefore(
        [run("a", by, "queued", { hold: HOLD }), run("b", by, "running", { startedAt: NOW })],
        "acme/m1",
      ),
      { waitingForMe: [], underWay: "a" },
    )
    // What it replaced counts what each of them had replaced.
    const firings = [firing(1, { run: "a", replaced: 3 }), firing(2, { run: "d" })]
    assert.strictEqual(replacedCountOf(firings, ["a", "d", "x"]), 4 + 1 + 1)
  })

  it("asks first again after 3 failures in a row alone since my yes, and only then", () => {
    const allowed = { ...savedRuleOf(undefined, daily, "acme", 0), allowed: { at: 100, saw: null } }
    const by: LaunchedBy = { _tag: "Rule", rule: "acme/m1", event: "e", depth: 1 }
    let n = 0
    const one = (status: RunStatus, patch: { readonly behind?: string } = {}, launchedBy = by) => {
      n += 1
      return run(`r${n}`, launchedBy, status, { createdAt: 100 + n, behind: "rule", ...patch })
    }
    const failed = () => one("failed")
    // Three failures: the last one names it.
    const three = [one("succeeded"), failed(), failed(), failed()]
    assert.strictEqual(fellBackRunOf(allowed, three), "r4")
    // Not when one of the last three succeeded; nor before the third.
    assert.isNull(fellBackRunOf(allowed, [failed(), one("succeeded"), failed(), failed()]))
    assert.isNull(fellBackRunOf(allowed, [failed(), failed(), one("running")]))
    // Interrupted and cancelled are passed over: neither a failure nor a success.
    const cut = [failed(), one("interrupted"), failed(), one("cancelled"), failed()]
    assert.strictEqual(fellBackRunOf(allowed, cut), cut[4]?.id ?? "")
    // What I released, or what runs a dry run, is not a start alone; nor is what came before my yes.
    const released: LaunchedBy = { ...by, released: true }
    assert.isNull(fellBackRunOf(allowed, [failed(), failed(), one("failed", {}, released)]))
    assert.isNull(fellBackRunOf(allowed, [failed(), failed(), one("failed", { behind: "me" })]))
    const before = run("old", by, "failed", { createdAt: 50, behind: "rule" })
    assert.isNull(fellBackRunOf(allowed, [before, failed(), failed()]))
    const dry = { ...failed(), grant: { behind: "rule", shadow: true } }
    assert.isNull(fellBackRunOf(allowed, [failed(), failed(), dry]))
    // Another rule's runs are not its own.
    const other: LaunchedBy = { ...by, rule: "acme/other" }
    assert.isNull(fellBackRunOf(allowed, [failed(), failed(), one("failed", {}, other)]))
    // A rule that asks first, or on events, never falls back.
    assert.isNull(fellBackRunOf({ ...allowed, allowed: null }, three))
    const onEvents = { ...savedRuleOf(undefined, spec(), "acme", 0), allowed: allowed.allowed }
    assert.isNull(fellBackRunOf(onEvents, three))
  })

  it("keeps that it fell back when saved, clears it on my yes, not when it asks first", () => {
    const fellBack = withFellBack(savedRuleOf(undefined, daily, "acme", 0), { at: 5, run: "r3" })
    assert.deepStrictEqual(savedRuleOf(fellBack, daily, "acme", 10).fellBack, { at: 5, run: "r3" })
    assert.deepStrictEqual(allowedRule([fellBack], "acme", "m1", null)[0]?.fellBack, {
      at: 5,
      run: "r3",
    })
    const again = allowedRule([fellBack], "acme", "m1", { at: 20, saw: null })[0]
    assert.isFalse(again !== undefined && "fellBack" in again)
  })

  it("reads a due time from its event, and nothing else", () => {
    const data = { dueAt: 1, lateMinutes: 40, missed: 2, why: "asleep", run: true }
    assert.deepStrictEqual(dueOf({ data }), {
      at: 1,
      lateMinutes: 40,
      missed: 2,
      why: "asleep",
      run: true,
    })
    assert.isNull(dueOf({ data: { ...data, why: "late" } }))
    assert.isNull(dueOf({ data: { ...data, run: "yes" } }))
  })
})

describe("a rule that starts as a dry run", () => {
  it("is one when it is created so, and saving it again never changes how it starts", () => {
    const born = savedRuleOf(undefined, spec({ start: "shadow" }), "acme", NOW)
    assert.deepStrictEqual(born.shadow, { since: NOW, seenAt: NOW })
    assert.isFalse("start" in born)
    const asked = savedRuleOf(undefined, spec({ start: "ask" }), "acme", NOW)
    assert.isFalse("shadow" in asked)
    // `start` is read when it is created only: a dry run stays one, a live rule stays live.
    const again = savedRuleOf(born, spec({ start: "ask", name: "Renamed" }), "acme", NOW + 1)
    assert.deepStrictEqual(again.shadow, born.shadow)
    const live = savedRuleOf(asked, spec({ start: "shadow" }), "acme", NOW + 1)
    assert.isFalse("shadow" in live)
  })

  it("goes live by either way out of it", () => {
    const born = savedRuleOf(undefined, spec({ start: "shadow" }), "acme", NOW)
    for (const allowed of [null, { at: NOW, saw: null }]) {
      const [out] = allowedRule([born], "acme", "m1", allowed)
      assert.isFalse(out !== undefined && "shadow" in out)
      assert.deepStrictEqual(out?.allowed, allowed)
    }
  })

  it("counts its dry runs of the day and of a run apart from its live starts", () => {
    const firings = [
      firing(1, { mode: "shadow" }),
      firing(2, { mode: "shadow" }),
      firing(3),
      firing(4, { mode: "shadow", released: true }),
    ]
    const today = dayOf(NOW)
    assert.strictEqual(launchedOn(firings, rule, today, dayOf), 1)
    assert.strictEqual(launchedOn(firings, rule, today, dayOf, "shadow"), 2)
    assert.strictEqual(launchedFor(firings, rule, "run-1", "shadow"), 2)
    // Kept as a live start is, however many other firings come.
    const flood = Array.from({ length: 1100 }, (_, i) => firing(10 + i, { mode: "ask" }))
    const kept = prunedFirings([...flood, firing(5000, { mode: "shadow" })], NOW)
    assert.isTrue(kept.some((one) => one.id === "acme/m1@ev-5000"))
  })

  it("holds back once five of its dry runs wait for me: launched after my look, or under way", () => {
    const of = (rule: string, released = false): LaunchedBy => ({
      _tag: "Rule",
      rule,
      event: "e",
      depth: 1,
      ...(released ? { released: true } : {}),
    })
    const dry = (id: string, by: LaunchedBy, status: RunStatus, createdAt: number) => ({
      ...run(id, by, status, { createdAt }),
      grant: { behind: "rule", shadow: true },
      parent: null,
    })
    const runs = [
      dry("old", of("acme/m1"), "succeeded", NOW - 10),
      dry("old-running", of("acme/m1"), "running", NOW - 9),
      dry("new", of("acme/m1"), "succeeded", NOW + 1),
      dry("mine", of("acme/m1", true), "succeeded", NOW + 2),
      dry("other", of("acme/m2"), "succeeded", NOW + 3),
      { ...run("live", of("acme/m1"), "succeeded", { createdAt: NOW + 4 }), parent: null },
      { ...dry("step", of("acme/m1"), "succeeded", NOW + 5), parent: "new" },
    ]
    const found = dryRunsOfRule(runs, "acme/m1")
    assert.deepStrictEqual(
      found.map((one) => one.id),
      ["new", "old-running", "old"],
    )
    assert.strictEqual(unseenDryRuns(found, NOW), 2)
    assert.deepStrictEqual([4, 5, 6].map(dryRunsDue), [false, true, true])
  })

  it("tells once that it stopped, and ends what it told once I looked", () => {
    const at = (due: boolean) => new Map([["acme/m1", { due, name: "Review", count: 5 }]])
    const first = dryRunsChanges(null, at(true))
    assert.deepStrictEqual([first.told, first.ended], [[], []])
    const stopped = dryRunsChanges(new Set(), at(true))
    assert.deepStrictEqual(stopped.told, [{ rule: "acme/m1", name: "Review", count: 5 }])
    assert.deepStrictEqual(dryRunsChanges(stopped.due, at(true)).told, [])
    assert.deepStrictEqual(dryRunsChanges(stopped.due, at(false)).ended, ["acme/m1"])
    assert.deepStrictEqual(dryRunsChanges(stopped.due, new Map()).ended, ["acme/m1"])
    const notice = dryRunsNoticeOf("acme/m1", "Review", 5)
    assert.deepStrictEqual(
      [notice.kind, notice.href, keyOf(notice.title)],
      [
        AUTOMATION_DRY_RUNS_KIND,
        "/automations?rule=acme%2Fm1",
        "core.notifications.notice.dryRuns.title",
      ],
    )
  })
})
