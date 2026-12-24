import type { TargetSnapshot } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { copyOf, newCopy, updateOf } from "./copy.ts"

const snapshot = (more: Partial<TargetSnapshot> = {}) =>
  ({
    ref: { kind: "tracker.issue", id: "7" },
    label: "ENG-7",
    title: "Slow",
    url: "https://tracker.example/7",
    stages: ["review"],
    values: {},
    ...more,
  }) as TargetSnapshot
const heldOf = (one: ReturnType<typeof copyOf>) => ({
  id: "tracker.issue:7",
  type: one.type,
  props: newCopy(one, 1, "shop"),
})

describe("the copy of a thing of my tools", () => {
  it("takes the state its kind names, else its first stage", () => {
    const stateOf = (values: TargetSnapshot["values"]) =>
      copyOf(snapshot({ values }), "Issue", "team").props.state
    assert.strictEqual(stateOf({ state: "Open", status: "x" }), "Open")
    assert.strictEqual(stateOf({ status: "Doing" }), "Doing")
    assert.strictEqual(stateOf({}), "review")
  })

  it("is as trusted as its titles, and less when it comes from outside", () => {
    assert.strictEqual(copyOf(snapshot(), "Issue", "team").trust, "team")
    assert.strictEqual(copyOf(snapshot({ outside: true }), "Issue", "team").trust, "outside")
  })

  it("changes only when its tool says something else, and never trusts it more", () => {
    const outside = copyOf(snapshot({ outside: true }), "Issue", "team")
    const held = heldOf(outside)
    assert.isNull(updateOf(held, outside))
    const next = updateOf(held, copyOf(snapshot({ title: "Fast" }), "Issue", "team"))
    assert.strictEqual(next?.title, "Fast")
    assert.strictEqual(next?.daive_trust, "outside")
    // Its words changed: its embedding is made again.
    assert.isNull(next?.daive_embedded)
    const state = updateOf(
      held,
      copyOf(snapshot({ outside: true, stages: ["done"] }), "Issue", "team"),
    )
    assert.notProperty(state, "daive_embedded")
  })
})
