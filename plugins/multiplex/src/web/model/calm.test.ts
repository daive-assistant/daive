import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { CALM_MS, calmAt, type Hand, IDLE_HAND, isStill } from "./calm.ts"

const Time = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 10_000_000 }))
const Since = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 60_000 }))
const Held = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 3 }))

const hand = (change: Partial<Hand>): Hand => ({ ...IDLE_HAND, ...change })

describe("the calm of the wall", () => {
  it("is calm for a hand that never touched it", () => {
    assert.isFalse(isStill(IDLE_HAND, CALM_MS))
    assert.strictEqual(calmAt(IDLE_HAND), CALM_MS)
  })

  it.prop(
    "is still while a button is down, a digit held or I type, whenever I last moved",
    [Time, Since, Schema.Boolean, Held, Schema.Boolean],
    ([movedAt, since, pressed, held, typing]) => {
      const busy = pressed || held > 0 || typing
      const now = hand({ pressed, held, typing, movedAt })
      if (busy) {
        assert.isTrue(isStill(now, movedAt + since))
        assert.isNull(calmAt(now))
      } else {
        assert.strictEqual(calmAt(now), movedAt + CALM_MS)
      }
    },
  )

  it.prop(
    "an idle hand is still for CALM_MS after it moved, and calm from then on",
    [Time, Since],
    ([movedAt, since]) => {
      const idle = hand({ movedAt })
      assert.strictEqual(isStill(idle, movedAt + since), since < CALM_MS)
      // The calm comes back exactly when it stops being still.
      const at = calmAt(idle)
      assert.isNotNull(at)
      if (at !== null) {
        assert.isTrue(isStill(idle, at - 1))
        assert.isFalse(isStill(idle, at))
      }
    },
  )
})
