import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  layOut,
  MARGIN,
  mountedOf,
  ROW,
  ROW_ASKS,
  ROW_GAP,
  ROW_OPEN,
  rowHeightOf,
  rowsOf,
  scrollToShow,
} from "./list.ts"

const Int = (minimum: number, maximum: number) =>
  Schema.Int.check(Schema.isBetween({ minimum, maximum }))

/** `count` seats taken, one in `every` empty, some open and some asking. */
const seatsOf = (count: number, every: number): ReadonlyArray<string | null> =>
  Array.from({ length: count }, (_, seat) => (every > 1 && seat % every === 0 ? null : `n${seat}`))

describe("the list", () => {
  it("has rows of 56 px, 88 px with a simple request, and an open one unfolds to 560 px at most", () => {
    assert.strictEqual(rowHeightOf({ open: false, simple: false }, 790), ROW)
    assert.strictEqual(rowHeightOf({ open: false, simple: true }, 790), ROW_ASKS)
    assert.strictEqual(rowHeightOf({ open: true, simple: true }, 790), ROW_OPEN)
    assert.strictEqual(rowHeightOf({ open: true, simple: false }, 400), 400)
    assert.strictEqual(rowHeightOf({ open: true, simple: false }, 20), ROW)
  })

  it.prop(
    "lays the rows out by seat, each at a fixed top, without overlap",
    [Int(0, 200), Int(0, 7), Int(0, 200), Int(200, 1200)],
    ([count, every, opened, room]) => {
      const seats = seatsOf(count, every)
      const open = new Set(
        seats[opened] === undefined || seats[opened] === null ? [] : [seats[opened]],
      )
      const simple = new Set(
        seats.filter((id, seat) => id !== null && seat % 3 === 0) as Array<string>,
      )
      const { rows, total } = layOut(rowsOf(seats, open, simple), room)
      assert.strictEqual(rows.length, seats.filter((id) => id !== null).length)
      rows.forEach((row, index) => {
        assert.strictEqual(seats[row.seat], row.id)
        const before = rows[index - 1]
        if (before !== undefined) {
          assert.isAbove(row.seat, before.seat)
          assert.strictEqual(row.top, before.top + before.height + ROW_GAP)
        } else assert.strictEqual(row.top, 0)
        assert.isAtMost(row.height, ROW_OPEN)
      })
      const last = rows.at(-1)
      assert.strictEqual(total, last === undefined ? 0 : last.top + last.height)
    },
  )

  it.prop(
    "mounts what crosses the box and its margins, and what is kept, nothing else",
    [Int(0, 200), Int(0, 14_000), Int(100, 1200), Int(0, 199)],
    ([count, scrollTop, height, kept]) => {
      const seats = seatsOf(count, 0)
      const { rows } = layOut(rowsOf(seats, new Set(), new Set()), height)
      const keep = new Set(seats[kept] === undefined ? [] : [`n${kept}`])
      const mounted = mountedOf(rows, { scrollTop, height }, keep)
      const ids = new Set(mounted.map((row) => row.id))
      for (const row of rows) {
        const crosses =
          row.top < scrollTop + height + MARGIN && row.top + row.height > scrollTop - MARGIN
        assert.strictEqual(ids.has(row.id), crosses || keep.has(row.id))
      }
      // Rows of fixed height: what is mounted follows the box, never the count.
      assert.isAtMost(mounted.length, Math.ceil((height + 2 * MARGIN) / (ROW + ROW_GAP)) + 2)
    },
  )

  it("mounts some twenty rows of 200 tiles, wherever the box is scrolled", () => {
    const seats = seatsOf(200, 0)
    const { rows, total } = layOut(rowsOf(seats, new Set(["n2"]), new Set(["n5"])), 790)
    assert.strictEqual(rows.length, 200)
    for (const scrollTop of [0, 3000, total - 790]) {
      const mounted = mountedOf(rows, { scrollTop, height: 790 }, new Set(["n0", "n2"]))
      assert.isAtMost(mounted.length, 26)
      assert.isTrue(mounted.some((row) => row.id === "n0"))
      assert.isTrue(mounted.some((row) => row.id === "n2"))
    }
    const atEnd = mountedOf(rows, { scrollTop: total - 790, height: 790 }, new Set())
    assert.strictEqual(atEnd.at(-1)?.id, "n199")
    assert.isFalse(atEnd.some((row) => row.id === "n100"))
  })

  it.prop(
    "scrolls a row into the box with the least move",
    [Int(0, 5000), Int(56, 560), Int(0, 6000), Int(100, 1200)],
    ([top, rowHeight, scrollTop, height]) => {
      const row = { id: "n", seat: 0, top, height: rowHeight }
      const next = scrollToShow(row, scrollTop, height)
      if (rowHeight <= height) {
        assert.isAtMost(next, row.top)
        assert.isAtLeast(next + height, row.top + row.height)
      } else assert.strictEqual(next, row.top)
      const seenWhole = row.top >= scrollTop && row.top + row.height <= scrollTop + height
      if (seenWhole && rowHeight < height) assert.strictEqual(next, scrollTop)
    },
  )
})
