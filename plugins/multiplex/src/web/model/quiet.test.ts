import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { QUIET, quietAt, quietChangesAt, quietFor } from "./quiet.ts"

const Time = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 10_000_000 }))
const Since = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 3_600_000 }))

describe("quiet", () => {
  it("says nothing under two minutes, then whole minutes", () => {
    assert.strictEqual(quietFor(0, QUIET - 1), null)
    assert.strictEqual(quietFor(0, QUIET), 120_000)
    assert.strictEqual(quietFor(0, 3 * 60_000 + 59_000), 180_000)
  })

  it.prop(
    "is quiet only from QUIET on, never more than the time since it moved",
    [Time, Since],
    ([movedAt, since]) => {
      const value = quietFor(movedAt, movedAt + since)
      assert.strictEqual(value === null, since < QUIET)
      if (value !== null) {
        assert.isAtMost(value, since)
        assert.isAbove(value, since - 60_000)
      }
    },
  )

  it.prop(
    "changes next at quietChangesAt, and not before",
    [Time, Since],
    ([movedAt, since]) => {
      const now = movedAt + since
      const at = quietChangesAt(movedAt, now)
      assert.isAbove(at, now)
      assert.strictEqual(quietFor(movedAt, at - 1), quietFor(movedAt, now))
      assert.notStrictEqual(quietFor(movedAt, at), quietFor(movedAt, now))
    },
  )

  it.prop(
    "quietAt keeps the quiet ones and the nearest change",
    [Schema.Array(Since).check(Schema.isMaxLength(12)), Time],
    ([ages, base]) => {
      const now = base + 3_600_000
      const moved = new Map(ages.map((age, index) => [`n${index}`, now - age] as const))
      const { quiet, next } = quietAt(moved, now)
      assert.strictEqual(next === null, moved.size === 0)
      for (const [id, movedAt] of moved) {
        assert.strictEqual(quiet.get(id) ?? null, quietFor(movedAt, now))
        if (next !== null) assert.isAtMost(next, quietChangesAt(movedAt, now))
      }
    },
  )
})
