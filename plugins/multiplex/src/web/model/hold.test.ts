import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { FREE, HELD_MS, type Hold, type HoldEvent, hold, isHeld, KEPT, releaseOf } from "./hold.ts"

const Event = Schema.Literals(["down", "up", "enter", "lost"])
const Step = Schema.Struct({
  event: Event,
  after: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1_000 })),
})
const Steps = Schema.Array(Step).check(Schema.isMaxLength(40))
const Rest = Schema.Literals(["Free", "Kept"])
const Long = Schema.Int.check(Schema.isBetween({ minimum: HELD_MS, maximum: 60_000 }))

/** Plays `steps` from `start`, time going forward. */
const play = (
  start: Hold,
  steps: ReadonlyArray<{ readonly event: HoldEvent; readonly after: number }>,
): Hold => {
  let at = 0
  let state = start
  for (const step of steps) {
    at += step.after
    state = hold(state, step.event, at)
  }
  return state
}

describe("holding a digit", () => {
  it("keeps a tile typed, gives the wall back after a hold, and keeps it after Enter", () => {
    const down = hold(FREE, "down", 0)
    assert.deepStrictEqual(hold(down, "up", HELD_MS - 1), KEPT)
    assert.deepStrictEqual(hold(down, "up", HELD_MS), FREE)
    assert.deepStrictEqual(hold(hold(down, "enter", 500), "up", 2_000), KEPT)
    assert.deepStrictEqual(hold(down, "lost", 10), FREE)
    assert.strictEqual(releaseOf(down, "up", 100), "kept")
    assert.strictEqual(releaseOf(down, "lost", 100), "back")
    assert.strictEqual(releaseOf(FREE, "up", 100), null)
  })

  it("ignores the key repeating and a second digit", () => {
    const down = hold(FREE, "down", 0)
    assert.deepStrictEqual(hold(down, "down", 400), down)
    assert.deepStrictEqual(hold(hold(down, "down", 400), "up", 600), FREE)
  })

  it.prop(
    "(12) leaves no key held once a sequence ends with up or lost",
    [Rest, Steps, Schema.Literals(["up", "lost"])],
    ([rest, steps, last]) => {
      const end = play({ _tag: rest }, [...steps, { event: last, after: 0 }])
      assert.isFalse(isHeld(end))
    },
  )

  it.prop(
    "(12) gives back the state before a long press",
    [Rest, Long, Schema.Literals(["up", "lost"]), Schema.Array(Schema.Literals(["down"]))],
    ([rest, long, last, repeats]) => {
      const before: Hold = { _tag: rest }
      const steps = [
        { event: "down" as const, after: 0 },
        ...repeats.map((event) => ({ event, after: 0 })),
        { event: last, after: long },
      ]
      assert.deepStrictEqual(play(before, steps), before)
    },
  )
})
