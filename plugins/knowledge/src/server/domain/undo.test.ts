import { assert, describe, it } from "@effect/vitest"
import type { ThingChange } from "./batch.ts"
import type { Held } from "./record.ts"
import type { Props } from "./statements.ts"
import { planUndo } from "./undo.ts"

const held = (id: string, props: Props, type = "Service"): Held => ({
  id,
  type,
  props: { daive_at: 5, ...props },
})
const changed = (before: Props | null, after: Props | null, type = "Service"): ThingChange => ({
  id: "a",
  title: "Payment",
  before: before === null ? null : { type, props: before },
  after: after === null ? null : { type: "Service", props: after },
})
const undo = (change: ThingChange, now: ReadonlyArray<Held>) =>
  planUndo(
    "shop",
    { things: [change], relations: [] },
    { things: new Map(now.map((one) => [one.id, one])), edges: [] },
  )

describe("undoing a write", () => {
  it("puts back the properties it touched and no other, with the words that go with them", () => {
    const { params, restored, kept } = undo(
      changed({ title: "Pay", text: null }, { title: "Payment", text: "New" }),
      [held("a", { title: "Payment", text: "New", owner: "me" })],
    )
    assert.deepStrictEqual([restored, kept], [1, []])
    assert.deepStrictEqual(params?.seen, [{ key: "shop/a", at: 5 }])
    assert.deepStrictEqual(params?.things[0]?.set, {
      title: "Pay",
      text: null,
      daive_words: "Pay\nme",
      daive_embedded: null,
      daive_embedding: null,
    })
  })

  it("does nothing of a write whose answer never came and that was not made", () => {
    assert.deepStrictEqual(undo(changed(null, { title: "Payment" }), []), {
      params: null,
      restored: 0,
      kept: [],
      left: { things: [], relations: [] },
    })
  })

  it("keeps what somebody changed since, a field added to it included", () => {
    const made = changed(null, { title: "Payment" })
    for (const now of [{ title: "Payments" }, { title: "Payment", owner: "me" }]) {
      assert.deepStrictEqual(undo(made, [held("a", now)]).kept, ["Payment"])
    }
    // Its embedding, computed since, is no change of anybody's.
    const embedded = held("a", { title: "Payment", daive_words: "x", daive_embedded: "m" })
    assert.strictEqual(undo(made, [embedded]).restored, 1)
  })

  it("does not write again what was made again since", () => {
    const removed = changed({ title: "Payment" }, null)
    assert.strictEqual(undo(removed, []).restored, 1)
    assert.deepStrictEqual(undo(removed, [held("a", { title: "Another" })]).kept, ["Payment"])
  })

  it("leaves a thing of my tools as its tool says it, no more trusted than it is now", () => {
    const at = { daive_target: "7", daive_kind: "tracker.issue" }
    const { params } = undo(
      changed({ summary: null, daive_trust: "team" }, { summary: "Slow", daive_trust: "own" }),
      [held("a", { ...at, title: "New", summary: "Slow", daive_trust: "outside" })],
    )
    assert.strictEqual(params?.things[0]?.set.daive_trust, "outside")
    assert.notProperty(params?.things[0]?.set, "title")
    assert.strictEqual(params?.things[0]?.set.summary, null)
  })

  it("has nothing left to undo of what is back already", () => {
    const { restored, kept } = undo(changed({ title: "Pay" }, { title: "Payment" }), [
      held("a", { title: "Pay" }),
    ])
    assert.deepStrictEqual([restored, kept], [0, []])
  })

  it("keeps a thing whose old type can no longer be written", () => {
    const removed = changed({ title: "Payment" }, null, "DaiveThing")
    assert.deepStrictEqual(undo(removed, []).kept, ["Payment"])
  })
})
