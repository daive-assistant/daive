import { AttentionGroup, type AttentionItem, literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  compareFacts,
  type Fact,
  rank,
  TIERS,
  tierOf,
} from "../../../src/server/attention/index.ts"

/** What a generated fact varies by: its group, its dates, a name its id is made unique from. */
const Drawn = Schema.Struct({
  name: Schema.String,
  group: AttentionGroup,
  since: Schema.Int,
  expiresAt: Schema.NullOr(Schema.Int),
  /** Flagged by its receipt, or not. */
  flagged: Schema.Boolean,
  /** Snoozed until then, or not. */
  snooze: Schema.NullOr(Schema.Int),
})
type Drawn = typeof Drawn.Type

const Facts = Schema.Array(Drawn)

/** The facts drawn, each id unique (its place is part of it), only answers expiring. */
const factsOf = (drawn: ReadonlyArray<Drawn>): ReadonlyArray<Fact> =>
  drawn.map((one, index) => ({
    id: `${one.name}#${index}`,
    group: one.group,
    source: { _tag: "Session", id: String(index) },
    title: literal(one.name),
    context: null,
    why: literal("waits"),
    since: one.since,
    expiresAt: one.group === "answer" ? one.expiresAt : null,
    href: "/",
    done: null,
    flagged: one.flagged,
  }))

const snoozesOf = (drawn: ReadonlyArray<Drawn>): ReadonlyMap<string, number> =>
  new Map(
    drawn.flatMap((one, index) =>
      one.snooze === null ? [] : [[`${one.name}#${index}`, one.snooze]],
    ),
  )

const ids = (items: ReadonlyArray<AttentionItem>) => items.map((item) => item.id)

/** A shuffle drawn from `seed`: the same seed, the same order. */
const shuffled = <A>(all: ReadonlyArray<A>, seed: number): ReadonlyArray<A> => {
  const copy = [...all]
  let state = Math.abs(seed) + 1
  for (let at = copy.length - 1; at > 0; at--) {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    const other = state % (at + 1)
    const kept = copy[at] as A
    copy[at] = copy[other] as A
    copy[other] = kept
  }
  return copy
}

describe("rank", () => {
  it.prop(
    "(1) does not depend on the order it is given the facts in",
    [Facts, Schema.Int, Schema.Int],
    ([drawn, seed, now]) => {
      const facts = factsOf(drawn)
      const snoozes = snoozesOf(drawn)
      const one = rank(facts, snoozes, now)
      const other = rank(shuffled(facts, seed), snoozes, now)
      assert.deepStrictEqual(ids(other.items), ids(one.items))
      assert.deepStrictEqual(ids(other.snoozed), ids(one.snoozed))
    },
  )

  it.prop("(2) never goes back up a tier", [Facts, Schema.Int], ([drawn, now]) => {
    const { items } = rank(factsOf(drawn), snoozesOf(drawn), now)
    const places = items.map((item) => TIERS.indexOf(item.tier))
    assert.deepStrictEqual(
      places,
      places.toSorted((a, b) => a - b),
    )
    for (const item of items) assert.strictEqual(item.tier, tierOf(item))
  })

  it.prop("(3) puts the soonest to stop first among those that expire", [Facts], ([drawn]) => {
    const { items } = rank(factsOf(drawn), new Map(), 0)
    const expiring = items
      .filter((item) => item.tier === "expiring")
      .map((item) => item.expiresAt ?? 0)
    assert.deepStrictEqual(
      expiring,
      expiring.toSorted((a, b) => a - b),
    )
  })

  it.prop("(4) at an equal key, orders by since, then by id", [Facts], ([drawn]) => {
    const facts = factsOf(drawn)
    const flagged = new Map(facts.map((fact) => [fact.id, fact.flagged] as const))
    const { items } = rank(facts, new Map(), 0)
    for (let at = 1; at < items.length; at++) {
      const before = items[at - 1] as AttentionItem
      const after = items[at] as AttentionItem
      if (before.tier !== after.tier || (before.expiresAt ?? 0) !== (after.expiresAt ?? 0)) continue
      if (flagged.get(before.id) !== flagged.get(after.id)) continue
      assert.isTrue(
        before.since < after.since || (before.since === after.since && before.id < after.id),
      )
    }
  })

  it.prop(
    "(4b) puts what is flagged before what is not, at an equal place and an equal stop",
    [Facts],
    ([drawn]) => {
      const facts = factsOf(drawn)
      const flagged = new Map(facts.map((fact) => [fact.id, fact.flagged] as const))
      const { items } = rank(facts, new Map(), 0)
      for (let at = 1; at < items.length; at++) {
        const before = items[at - 1] as AttentionItem
        const after = items[at] as AttentionItem
        if (before.tier !== after.tier || (before.expiresAt ?? 0) !== (after.expiresAt ?? 0))
          continue
        assert.isFalse(flagged.get(before.id) === false && flagged.get(after.id) === true)
      }
    },
  )

  it.prop(
    "(5) shares the facts between items and snoozed, none lost, none twice",
    [Facts, Schema.Int],
    ([drawn, now]) => {
      const facts = factsOf(drawn)
      const view = rank(facts, snoozesOf(drawn), now)
      const all = [...ids(view.items), ...ids(view.snoozed)]
      assert.strictEqual(new Set(all).size, all.length)
      assert.sameMembers(
        all,
        facts.map((fact) => fact.id),
      )
      for (const item of view.snoozed) assert.isTrue((item.snoozedUntil ?? 0) > now)
      for (const item of view.items) assert.isNull(item.snoozedUntil)
    },
  )

  it.prop("(6) takes a snooze that is over for none", [Facts, Schema.Int], ([drawn, now]) => {
    const facts = factsOf(drawn)
    const over = new Map(
      [...snoozesOf(drawn)].map(([id, until]) => [id, Math.min(until, now)] as const),
    )
    assert.deepStrictEqual(rank(facts, over, now), rank(facts, new Map(), now))
  })

  it.prop(
    "(7) taking a fact away changes neither the order nor the content of the others",
    [Facts, Schema.Int, Schema.Int],
    ([drawn, pick, now]) => {
      const facts = factsOf(drawn)
      if (facts.length === 0) return
      const gone = facts[Math.abs(pick) % facts.length] as Fact
      const snoozes = snoozesOf(drawn)
      const before = rank(facts, snoozes, now)
      const after = rank(
        facts.filter((fact) => fact.id !== gone.id),
        snoozes,
        now,
      )
      const without = (items: ReadonlyArray<AttentionItem>) =>
        items.filter((item) => item.id !== gone.id)
      assert.deepStrictEqual(after.items, without(before.items))
      assert.deepStrictEqual(after.snoozed, without(before.snoozed))
    },
  )

  it.prop(
    "(8) gives the soonest expiresAt of what waits as the next deadline",
    [Facts, Schema.Int],
    ([drawn, now]) => {
      const view = rank(factsOf(drawn), snoozesOf(drawn), now)
      const deadlines = view.items.flatMap((item) =>
        item.expiresAt === null ? [] : [item.expiresAt],
      )
      assert.strictEqual(view.nextDeadline, deadlines.length === 0 ? null : Math.min(...deadlines))
    },
  )

  it("orders two facts by themselves alone", () => {
    const [late, soon, parked] = factsOf([
      { name: "late", group: "answer", since: 1, expiresAt: 900, flagged: false, snooze: null },
      { name: "soon", group: "answer", since: 2, expiresAt: 300, flagged: false, snooze: null },
      { name: "parked", group: "answer", since: 0, expiresAt: null, flagged: false, snooze: null },
    ]) as [Fact, Fact, Fact]
    assert.isBelow(compareFacts(soon, late), 0)
    assert.isBelow(compareFacts(late, parked), 0)
    assert.deepStrictEqual(ids(rank([parked, late, soon], new Map(), 0).items), [
      soon.id,
      late.id,
      parked.id,
    ])
  })

  it("puts a flagged line before an older one of its place, and no further", () => {
    const [old, flagged, broken] = factsOf([
      { name: "old", group: "review", since: 1, expiresAt: null, flagged: false, snooze: null },
      { name: "flagged", group: "review", since: 9, expiresAt: null, flagged: true, snooze: null },
      { name: "broken", group: "broken", since: 5, expiresAt: null, flagged: false, snooze: null },
    ]) as [Fact, Fact, Fact]
    assert.isBelow(compareFacts(flagged, old), 0)
    assert.deepStrictEqual(ids(rank([old, flagged, broken], new Map(), 0).items), [
      broken.id,
      flagged.id,
      old.id,
    ])
  })
})
