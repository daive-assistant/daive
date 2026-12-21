import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { geometryOf } from "./cells.ts"
import { byHand, glancing, NOTHING_OPEN, type Opened, openedTracks } from "./opened.ts"

const Seats = Schema.Array(Schema.Boolean).check(Schema.isMaxLength(60))
const Gesture = Schema.Struct({
  by: Schema.Literals(["hand", "glance"]),
  seat: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 70 }))),
})
const Gestures = Schema.Array(Gesture).check(Schema.isMaxLength(30))

describe("what is open", () => {
  it.prop(
    "(13) never stretches more than two tracks on an axis, one tile by the hand, one by a glance",
    [Seats, Gestures],
    ([taken, gestures]) => {
      const seats = taken.map((yes, seat) => (yes ? `n${seat}` : null))
      let opened: Opened = NOTHING_OPEN
      for (const gesture of gestures) {
        const id = gesture.seat === null ? null : (seats[gesture.seat] ?? `away${gesture.seat}`)
        opened = gesture.by === "hand" ? byHand(opened, id) : glancing(opened, id)
        const tracks = openedTracks(opened, seats)
        assert.isAtMost(tracks.columns.length, 2)
        assert.isAtMost(tracks.rows.length, 2)
        assert.isTrue(opened.hand === null || opened.hand !== opened.glance)
        const geometry = geometryOf(seats)
        for (const column of tracks.columns) assert.isBelow(column, geometry.columns.length)
        for (const row of tracks.rows) assert.isBelow(row, geometry.rows.length)
      }
    },
  )
})
