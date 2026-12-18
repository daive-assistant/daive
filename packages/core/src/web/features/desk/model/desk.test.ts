import { AttentionItem, type AttentionTier, literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { tierGroupsOf, waitingCountOf, withWaitingCount } from "./desk.ts"

const item = (id: string, tier: AttentionTier) =>
  new AttentionItem({
    id,
    group: tier === "expiring" || tier === "blocking" ? "answer" : tier,
    tier,
    source: { _tag: "Session", id },
    title: literal(id),
    context: null,
    why: literal("waits"),
    since: 0,
    expiresAt: null,
    snoozedUntil: null,
    href: `/sessions/${id}`,
    done: null,
  })

describe("the desk's model", () => {
  it("groups the lines by place, keeping the server's order", () => {
    const groups = tierGroupsOf([
      item("a", "expiring"),
      item("b", "expiring"),
      item("c", "broken"),
      item("d", "review"),
    ])
    assert.deepStrictEqual(
      groups.map((group) => [group.tier, group.items.map((one) => one.id)]),
      [
        ["expiring", ["a", "b"]],
        ["broken", ["c"]],
        ["review", ["d"]],
      ],
    )
  })

  it("counts what waits in the title, nothing when nothing does", () => {
    const view = { items: [item("a", "review")], snoozed: [], nextDeadline: null }
    assert.strictEqual(waitingCountOf(view), 1)
    assert.isNull(waitingCountOf({ ...view, items: [] }))
    assert.strictEqual(withWaitingCount("Desk · Daive", 7), "(7) Desk · Daive")
    assert.strictEqual(withWaitingCount("Desk · Daive", null), "Desk · Daive")
  })
})
