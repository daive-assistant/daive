import type { DaiveEvent, Rule } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  burstsOf,
  dueAtOf,
  type HeldEvents,
  heldAfter,
  heldIn,
  withHeld,
  withoutHeld,
} from "../../../src/server/triggers/domain/gather.ts"
import { RulesFile, withRules } from "../../../src/server/triggers/domain/rules.ts"

const SECOND = 1_000
const GATHER = { quietMs: 60 * SECOND, atMostMs: 300 * SECOND }
const GENERAL = { kind: "chat.channel", id: "general" } as const
const DESIGN = { kind: "chat.channel", id: "design" } as const

const RULE: Rule = {
  id: "follow",
  name: "Follow",
  enabled: true,
  on: ["chat.channel.message"],
  where: { mine: false },
  subject: { kind: "agent", name: "follow" },
  inputs: {},
  gather: GATHER,
  owner: "chat",
  since: 0,
  createdAt: 0,
  updatedAt: 0,
  allowed: null,
}

const message = (at: number, more: Partial<DaiveEvent> = {}): DaiveEvent => ({
  id: `ev-${at}`,
  name: "chat.channel.message",
  at,
  source: { owner: "chat" },
  data: { mine: false },
  trust: "team",
  entity: GENERAL,
  ...more,
})

const holding = (...events: ReadonlyArray<DaiveEvent>): ReadonlyArray<HeldEvents> =>
  events.reduce<ReadonlyArray<HeldEvents>>((held, event) => withHeld(held, RULE, event), [])

/** When what is held on `target` is due, in seconds. */
const dueOn = (held: ReadonlyArray<HeldEvents>, target: HeldEvents["target"]) => {
  const one = heldIn(held, { owner: "chat", rule: "follow", target })
  return one === undefined ? null : dueAtOf(GATHER, one) / SECOND
}

describe("the events a rule gathers", () => {
  it("are due once it is quiet, each new one putting it off", () => {
    const one = holding(message(0))
    assert.strictEqual(dueOn(one, GENERAL), 60)
    const two = withHeld(one, RULE, message(50 * SECOND))
    assert.strictEqual(dueOn(two, GENERAL), 110)
    assert.deepStrictEqual(
      [two[0]?.count, two[0]?.first.id, two[0]?.last.id],
      [2, "ev-0", "ev-50000"],
    )
  })

  it("are due at most so long after the first, however many come", () => {
    const steady = holding(...Array.from({ length: 10 }, (_, i) => message(i * 30 * SECOND)))
    assert.strictEqual(steady[0]?.count, 10)
    // Quiet would be at 330 s: the wait of 300 s ends first.
    assert.strictEqual(dueOn(steady, GENERAL), 300)
  })

  it("are held apart for each target, and for events about none", () => {
    const held = holding(message(0), message(20 * SECOND, { entity: DESIGN }), message(40 * SECOND))
    const { entity: _, ...about } = message(50 * SECOND)
    const all = withHeld(held, RULE, about)
    assert.deepStrictEqual(
      [dueOn(all, GENERAL), dueOn(all, DESIGN), dueOn(all, null)],
      [100, 80, 110],
    )
    assert.deepStrictEqual(
      all.map((one) => one.count),
      [2, 1, 1],
    )
  })

  it("are held apart for each workspace they happened in, when they are about no entity", () => {
    const about = (at: number) => {
      const { entity: _, ...event } = message(at)
      return event
    }
    const held = [
      ["api", 0],
      ["web", 1],
      ["api", 2],
      [null, 3],
    ] as const
    const all = held.reduce<ReadonlyArray<HeldEvents>>(
      (now, [workspace, at]) => withHeld(now, RULE, about(at), workspace),
      [],
    )
    assert.deepStrictEqual(
      all.map((one) => [one.workspace, one.count]),
      [
        ["api", 2],
        ["web", 1],
        [undefined, 1],
      ],
    )
    // One about an entity is its target's, wherever it happened.
    assert.notProperty(withHeld([], RULE, message(0), "api")[0], "workspace")
  })

  it("count each event once, read again or not, and keep that one came from outside", () => {
    const held = holding(message(0, { trust: "outside" }), message(SECOND))
    assert.strictEqual(withHeld(held, RULE, message(SECOND)), held)
    assert.strictEqual(withHeld(held, RULE, message(0)), held)
    assert.isTrue(held[0]?.outside)
  })

  it("are due at once when the rule no longer gathers", () => {
    const [held] = holding(message(5 * SECOND))
    assert.strictEqual(held === undefined ? null : dueAtOf(undefined, held), 5 * SECOND)
  })

  it("leave once fired, but not when another came since", () => {
    const held = holding(message(0), message(0, { id: "ev-d", entity: DESIGN }))
    const fired = held[0] as HeldEvents
    assert.deepStrictEqual(
      withoutHeld(held, fired).map((one) => one.target),
      [DESIGN],
    )
    const more = withHeld(held, RULE, message(SECOND))
    assert.strictEqual(withoutHeld(more, fired), more)
  })

  it("are dropped by a rule turned off, removed or saved with other events or conditions", () => {
    const held = holding(message(0))
    const after = (...rules: ReadonlyArray<Rule>) => heldAfter(held, [RULE], rules).length
    assert.strictEqual(after({ ...RULE, name: "Renamed", perDay: 40, inputs: { a: 1 } }), 1)
    assert.strictEqual(after({ ...RULE, gather: { ...GATHER, quietMs: 10 * SECOND } }), 1)
    assert.strictEqual(after({ ...RULE, on: [...RULE.on, ...RULE.on], whereOn: {} }), 1)
    assert.strictEqual(after({ ...RULE, enabled: false }), 0)
    assert.strictEqual(after({ ...RULE, on: ["chat.channel.edited"] }), 0)
    assert.strictEqual(after({ ...RULE, where: {} }), 0)
    assert.strictEqual(after({ ...RULE, whereOn: { "chat.channel.message": { bot: false } } }), 0)
    assert.strictEqual(after(), 0)
    assert.strictEqual(after({ ...RULE, owner: "other" }), 0)
  })

  it("are kept beside the rules, a file of before reading as it did", () => {
    const old = { version: 2, rules: [], readUpTo: null }
    const read = Schema.decodeUnknownSync(RulesFile)(old)
    assert.deepStrictEqual(read, old as never)
    const file: RulesFile = {
      version: 2,
      rules: [RULE],
      readUpTo: null,
      gathering: holding(message(0)),
    }
    assert.strictEqual(withRules(file, [RULE]).gathering?.length, 1)
    // Nothing held any more: the key goes.
    assert.notProperty(withRules(file, []), "gathering")
  })
})

describe("the bursts of a replay", () => {
  it("each start once, on their last event, by target", () => {
    const at = (seconds: number, entity: DaiveEvent["entity"] = GENERAL) =>
      message(seconds * SECOND, { id: `${entity?.id}-${seconds}`, entity: entity ?? GENERAL })
    const events = [at(0), at(10, DESIGN), at(30), at(200), at(210)]
    const bursts = burstsOf(GATHER, events, () => undefined)
    assert.deepStrictEqual(
      bursts.map((event) => event.id),
      ["design-10", "general-30", "general-210"],
    )
  })

  it("start apart in each workspace, for events about no entity", () => {
    const events = [0, 10, 20].map((seconds) => {
      const { entity: _, ...about } = message(seconds * SECOND)
      return about
    })
    const bursts = burstsOf(GATHER, events, (event) => (event.at === 10 * SECOND ? "web" : "api"))
    assert.deepStrictEqual(
      bursts.map((event) => event.at / SECOND),
      [10, 20],
    )
  })
})
