import { AttentionItem, type AttentionTier, literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  shownLinesOf,
  TIER_SHOWN,
  tierGroupsOf,
  waitDetailOf,
  waitingCountOf,
  withWaitingMark,
} from "./desk.ts"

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
    assert.strictEqual(withWaitingMark("Desk · Daive", "7"), "(7) Desk · Daive")
    assert.strictEqual(withWaitingMark("Desk · Daive", null), "Desk · Daive")
  })

  it("draws 20 lines a place, the rest counted, the line open always, a place expanded whole", () => {
    const many = Array.from({ length: TIER_SHOWN + 3 }, (_, at) => item(`r${at}`, "review"))
    const order = [item("b", "broken"), ...many, item("a", "expiring")]
    const cut = shownLinesOf(order, new Set(), "r21")
    assert.deepStrictEqual(
      cut.lines.slice(0, 2).map((one) => one.id),
      ["a", "b"],
    )
    assert.lengthOf(cut.lines, 2 + TIER_SHOWN + 1)
    assert.isTrue(cut.lines.some((one) => one.id === "r21"))
    assert.strictEqual(cut.more.get("review"), 2)
    const whole = shownLinesOf(order, new Set(["review"]), null)
    assert.lengthOf(whole.lines, order.length)
    assert.strictEqual(whole.more.size, 0)
  })
})

describe("a run's detail", () => {
  it("says what a Confirm does, why a Reply or a Kind waits, and nothing of the others", () => {
    const preview = {
      operation: "post_review",
      label: literal("Post a review with 3 comments"),
      target: null,
      text: null,
      facts: [],
    }
    assert.deepStrictEqual(
      waitDetailOf({ _tag: "Confirm", id: "w", since: 0, preview, allow: null, deny: null }),
      literal("Post a review with 3 comments"),
    )
    assert.deepStrictEqual(
      waitDetailOf({ _tag: "Reply", id: "w", since: 0, session: "s", reason: literal("blocked") }),
      literal("blocked"),
    )
    assert.deepStrictEqual(
      waitDetailOf({
        _tag: "Kind",
        id: "w",
        since: 0,
        reason: literal("a form"),
        forMe: true,
        until: null,
      }),
      literal("a form"),
    )
    assert.isNull(
      waitDetailOf({ _tag: "Session", id: "w", since: 0, session: "s", request: "r" }),
    )
  })
})
