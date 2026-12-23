import { assert, describe, it } from "@effect/vitest"
import type { Allowed, AloneSight, RuleSpec } from "./Rule.ts"
import { aloneSightOf, seenOf, sightChanges, standingOf } from "./sight.ts"

const FAILED = "forge.merge_request.pipelineFailed"
const CLOSED = "forge.merge_request.closed"

const spec = (more: Partial<RuleSpec> = {}): RuleSpec => ({
  id: "fix-ci",
  name: "Fix the pipeline",
  enabled: true,
  on: [FAILED],
  where: { status: "failed" },
  subject: { kind: "agent", name: "fix-ci" },
  inputs: { tone: "short", turns: 40 },
  ...more,
})

const ACTION = { digest: "d-1" }

const sightOf = (more: Partial<RuleSpec> = {}, action = ACTION): AloneSight => {
  const sight = aloneSightOf(spec(more), action)
  if (sight === null) throw new Error("no sight")
  return sight
}

const seen = (more: Partial<RuleSpec> = {}, action = ACTION) => seenOf(sightOf(more, action))

describe("what I see when I let a rule start alone", () => {
  it("is nothing while its action is not known", () => {
    assert.isNull(aloneSightOf(spec(), null))
  })

  it("changes its fingerprint with each field it holds", () => {
    const base = seen()
    const others = [
      seen({}, { digest: "d-2" }),
      seen({ subject: { kind: "agent", name: "other" } }),
      seen({ subject: { kind: "script", name: "fix-ci" } }),
      seen({ inputs: { tone: "detailed", turns: 40 } }),
      seen({ inputs: { tone: "short" } }),
      seen({ on: [FAILED, CLOSED] }),
      seen({ where: { status: "canceled" } }),
      seen({ whereOn: { [FAILED]: { mine: true } } }),
      seen({ workspace: "api" }),
    ]
    for (const other of others) assert.notStrictEqual(other, base)
    assert.strictEqual(new Set(others).size, others.length)
  })

  it("counts the inputs taken from the event, and keeps the fingerprint of a rule without any", () => {
    const base = seen()
    assert.strictEqual(seen({ inputsFrom: {} }), base)
    const from = seen({ inputsFrom: { branch: "branch" } })
    assert.notStrictEqual(from, base)
    assert.notStrictEqual(seen({ inputsFrom: { branch: "target" } }), from)
    assert.deepInclude(sightChanges(sightOf(), sightOf({ inputsFrom: { branch: "ref" } })), {
      _tag: "InputFrom",
      name: "branch",
      before: null,
      after: "ref",
    })
  })

  it("keeps its fingerprint whatever the order of keys and events, the name, enabled or editor", () => {
    const base = seen({ on: [FAILED, CLOSED] })
    assert.strictEqual(seen({ on: [CLOSED, FAILED, CLOSED] }), base)
    assert.strictEqual(seen({ on: [FAILED, CLOSED], inputs: { turns: 40, tone: "short" } }), base)
    assert.strictEqual(
      seen({ on: [FAILED, CLOSED], name: "Renamed", enabled: false, editor: "/p/x" }),
      base,
    )
  })

  it("holds when a rule starts at a time, and tells it as a change of when", () => {
    const at9 = {
      when: { _tag: "Days", days: ["mon"], at: ["09:00"] },
      late: { run: "once", within: 720 },
    } as const
    const at10 = { ...at9, when: { ...at9.when, at: ["10:00"] } } as const
    // A rule on events is seen as it always was: no `schedule` key.
    assert.notProperty(sightOf(), "schedule")
    assert.notStrictEqual(seen({ schedule: at9 }), seen())
    assert.notStrictEqual(seen({ schedule: at10 }), seen({ schedule: at9 }))
    assert.deepStrictEqual(sightChanges(sightOf({ schedule: at9 }), sightOf({ schedule: at10 })), [
      { _tag: "Other", part: "when" },
    ])
  })

  it("holds how a rule gathers and its own cap; without them, a yes of before keeps its print", () => {
    // The fingerprint of this sight before rules gathered: a yes given then still holds.
    const { whereOn: _, ...bare } = spec()
    const sight = aloneSightOf(bare, ACTION)
    assert.strictEqual(sight === null ? null : seenOf(sight), "c78d8d57f524ab11")
    assert.notProperty(sightOf(), "gather")
    assert.notProperty(sightOf(), "perDay")
    const gather = { quietMs: 60_000, atMostMs: 300_000 }
    const prints = [
      seen(),
      seen({ gather }),
      seen({ gather: { ...gather, quietMs: 30_000 } }),
      seen({ gather: { ...gather, atMostMs: 600_000 } }),
      seen({ perDay: 40 }),
      seen({ gather, perDay: 40 }),
    ]
    assert.strictEqual(new Set(prints).size, prints.length)
    assert.deepStrictEqual(sightChanges(sightOf(), sightOf({ gather })), [
      { _tag: "Gather", before: null, after: gather },
    ])
    assert.deepStrictEqual(sightChanges(sightOf({ gather, perDay: 40 }), sightOf({ gather })), [
      { _tag: "PerDay", before: 40, after: null },
    ])
  })

  it("holds both how it gathers and what it takes from its event, each told apart", () => {
    const inputsFrom = { branch: "branch" }
    // The fingerprint of this sight before rules gathered: a yes given then still holds.
    assert.strictEqual(seen({ inputsFrom }), "a10f20fc7bf76dd2")
    const both = { inputsFrom, gather: { quietMs: 60_000, atMostMs: 300_000 }, perDay: 40 }
    const prints = [
      seen(both),
      seen({ ...both, inputsFrom: { branch: "ref" } }),
      seen({ ...both, perDay: 41 }),
      seen({ ...both, gather: { quietMs: 30_000, atMostMs: 300_000 } }),
      seen({ inputsFrom }),
    ]
    assert.strictEqual(new Set(prints).size, prints.length)
    assert.deepStrictEqual(
      sightChanges(sightOf(), sightOf(both)).map((change) => change._tag),
      ["InputFrom", "Gather", "PerDay"],
    )
  })

  it("gives the same fingerprint back once a change is undone", () => {
    const before = seen()
    assert.notStrictEqual(seen({ inputs: { tone: "detailed", turns: 40 } }), before)
    assert.strictEqual(seen({ inputs: { tone: "short", turns: 40 } }), before)
  })
})

describe("where a rule stands", () => {
  const yes = (saw: AloneSight | null): Allowed => ({ at: 1, saw })

  it("is a dry run while it starts as one, whatever my yes and its action", () => {
    const shadow = { since: 1, seenAt: 1 }
    assert.strictEqual(standingOf(null, sightOf(), shadow), "shadow")
    assert.strictEqual(standingOf(yes(sightOf()), null, shadow), "shadow")
    assert.strictEqual(standingOf(yes(sightOf()), sightOf(), null), "alone")
  })

  it("asks without my yes, even with its action unknown", () => {
    assert.strictEqual(standingOf(null, sightOf()), "ask")
    assert.strictEqual(standingOf(null, null), "ask")
  })

  it("is unknown when its action is, even with a yes given before Daive kept what I saw", () => {
    assert.strictEqual(standingOf(yes(sightOf()), null), "unknown")
    assert.strictEqual(standingOf(yes(null), null), "unknown")
  })

  it("starts alone on a yes that kept nothing, or on what I saw; changed otherwise", () => {
    assert.strictEqual(standingOf(yes(null), sightOf()), "alone")
    assert.strictEqual(standingOf(yes(sightOf()), sightOf({ name: "Renamed" })), "alone")
    assert.strictEqual(standingOf(yes(sightOf()), sightOf({}, { digest: "d-2" })), "changed")
  })
})

describe("what changed since my yes", () => {
  it("says the action, each input, when and where", () => {
    assert.deepStrictEqual(sightChanges(sightOf(), sightOf()), [])
    assert.deepStrictEqual(
      sightChanges(
        sightOf(),
        sightOf(
          {
            inputs: { tone: "detailed", model: "opus" },
            on: [CLOSED],
            workspace: "api",
          },
          { digest: "d-2" },
        ),
      ),
      [
        { _tag: "Action" },
        { _tag: "Input", name: "model", before: null, after: "opus" },
        { _tag: "Input", name: "tone", before: "short", after: "detailed" },
        { _tag: "Input", name: "turns", before: 40, after: null },
        { _tag: "Other", part: "when" },
        { _tag: "Other", part: "where" },
      ],
    )
  })
})
