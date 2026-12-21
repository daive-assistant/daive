import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { cellOf, fits, geometryOf, gridOf, placeOf } from "./cells.ts"
import { tracksOf } from "./tracks.ts"

const Count = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 200 }))
const Taken = Schema.Array(Schema.Boolean).check(Schema.isMaxLength(120))

/** Seats taken where `taken` says so, each by a node of its own. */
const seatsOf = (taken: ReadonlyArray<boolean>): ReadonlyArray<string | null> =>
  taken.map((yes, seat) => (yes ? `n${seat}` : null))

describe("where a seat sits", () => {
  it("puts the first nine seats as 1 2 5 / 3 4 6 / 7 8 9", () => {
    const grid = [0, 1, 2].map((row) =>
      [0, 1, 2].map((column) =>
        [...Array(9).keys()].findIndex(
          (seat) => cellOf(seat).column === column && cellOf(seat).row === row,
        ),
      ),
    )
    assert.deepStrictEqual(grid, [
      [0, 1, 4],
      [2, 3, 5],
      [6, 7, 8],
    ])
  })

  it.prop(
    "(1) gives each seat a cell of its own, and seats 0 to n - 1 fill gridOf(n)",
    [Count],
    ([count]) => {
      const cells = Array.from({ length: count }, (_, seat) => cellOf(seat))
      const keys = new Set(cells.map((cell) => `${cell.column},${cell.row}`))
      assert.strictEqual(keys.size, count)
      const { columns, rows } = gridOf(count)
      for (const cell of cells) {
        assert.isTrue(cell.column < columns && cell.row < rows)
      }
      // Filled: no column and no row of the grid is left empty.
      assert.strictEqual(new Set(cells.map((cell) => cell.column)).size, columns)
      assert.strictEqual(new Set(cells.map((cell) => cell.row)).size, rows)
    },
  )

  it.prop("(2) moves no seat when one more comes", [Count], ([count]) => {
    const before = Array.from({ length: count }, (_, seat) => cellOf(seat))
    const after = Array.from({ length: count + 1 }, (_, seat) => cellOf(seat))
    assert.deepStrictEqual(after.slice(0, count), before)
  })
})

describe("the tracks the wall shows", () => {
  it.prop(
    "(5) shows no track without a tile, and every taken seat on shown tracks",
    [Taken],
    ([taken]) => {
      const seats = seatsOf(taken)
      const geometry = geometryOf(seats)
      const cells = seats.flatMap((id, seat) => (id === null ? [] : [cellOf(seat)]))
      for (const column of geometry.columns) {
        assert.isTrue(cells.some((cell) => cell.column === column))
      }
      for (const row of geometry.rows) assert.isTrue(cells.some((cell) => cell.row === row))
      seats.forEach((id, seat) => {
        if (id !== null) {
          assert.isTrue(fits(seat, geometry))
          assert.isNotNull(placeOf(seat, geometry))
        }
      })
    },
  )

  it.prop(
    "(5) lets a tile alone fill the box",
    [Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 200 }))],
    ([seat]) => {
      const seats = Array.from({ length: seat + 1 }, (_, at) => (at === seat ? "alone" : null))
      const geometry = geometryOf(seats)
      assert.deepStrictEqual([geometry.columns.length, geometry.rows.length], [1, 1])
      const width = tracksOf({ count: 1, room: 1330, opened: [], want: 640, least: 120 })
      const height = tracksOf({ count: 1, room: 790, opened: [0], want: 560, least: 56 })
      assert.deepStrictEqual([width, height], [[1330], [790]])
    },
  )

  it("folds the columns and rows of seats 3 and 9 alone into a 2×2", () => {
    const seats = [null, null, "three", null, null, null, null, null, "nine"]
    assert.deepStrictEqual(geometryOf(seats), { columns: [0, 2], rows: [1, 2] })
  })
})
