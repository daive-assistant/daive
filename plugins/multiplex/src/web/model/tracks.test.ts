import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { cellOf, GAP, geometryOf } from "./cells.ts"
import { LEAST, OPEN, tracksOf } from "./tracks.ts"

const BOX = { width: 1330, height: 790 }

/** The columns and rows of `count` seats in the box, the tile `open` (from 0) opened if given. */
const wallIn = (count: number, open: number | null) => {
  const seats = Array.from({ length: count }, (_, seat) => `n${seat}`)
  const geometry = geometryOf(seats)
  const cell = open === null ? null : cellOf(open)
  const column = cell === null ? [] : [geometry.columns.indexOf(cell.column)]
  const row = cell === null ? [] : [geometry.rows.indexOf(cell.row)]
  const round = (tracks: ReadonlyArray<number>) => tracks.map((track) => Math.round(track))
  return {
    columns: round(
      tracksOf({
        count: geometry.columns.length,
        room: BOX.width,
        opened: column,
        want: OPEN.width,
        least: LEAST.width,
      }),
    ),
    rows: round(
      tracksOf({
        count: geometry.rows.length,
        room: BOX.height,
        opened: row,
        want: OPEN.height,
        least: LEAST.height,
      }),
    ),
  }
}

const sizeOf = (wall: ReturnType<typeof wallIn>, column: number, row: number) =>
  `${wall.columns[column]} × ${wall.rows[row]}`

describe("the sizes of the tracks in 1330 × 790", () => {
  it("gives one tile the whole box, at rest and open", () => {
    assert.strictEqual(sizeOf(wallIn(1, null), 0, 0), "1330 × 790")
    assert.strictEqual(sizeOf(wallIn(1, 0), 0, 0), "1330 × 790")
  })

  it("gives four tiles 659 × 389, one open 659 × 560, the others 659 × 218", () => {
    assert.strictEqual(sizeOf(wallIn(4, null), 0, 0), "659 × 389")
    const open = wallIn(4, 0)
    assert.strictEqual(sizeOf(open, 0, 0), "659 × 560")
    assert.strictEqual(sizeOf(open, 1, 1), "659 × 218")
  })

  it("gives nine tiles 435 × 255, one open 640 × 560, the others 333 × 103", () => {
    assert.strictEqual(sizeOf(wallIn(9, null), 0, 0), "435 × 255")
    const open = wallIn(9, 0)
    assert.strictEqual(sizeOf(open, 0, 0), "640 × 560")
    assert.strictEqual(sizeOf(open, 1, 1), "333 × 103")
  })

  it("gives thirty tiles 212 × 148, one open 640 × 518, the others 126 × 56", () => {
    assert.strictEqual(sizeOf(wallIn(30, null), 0, 0), "212 × 148")
    const open = wallIn(30, 0)
    assert.strictEqual(sizeOf(open, 0, 0), "640 × 518")
    assert.strictEqual(sizeOf(open, 1, 1), "126 × 56")
  })

  it("gives seats 3 and 9 alone a 2×2 of 659 × 389", () => {
    const seats = [null, null, "three", null, null, null, null, null, "nine"]
    const geometry = geometryOf(seats)
    const columns = tracksOf({
      count: geometry.columns.length,
      room: BOX.width,
      opened: [],
      want: OPEN.width,
      least: LEAST.width,
    })
    const rows = tracksOf({
      count: geometry.rows.length,
      room: BOX.height,
      opened: [],
      want: OPEN.height,
      least: LEAST.height,
    })
    assert.deepStrictEqual(columns.map(Math.round), [659, 659])
    assert.deepStrictEqual(rows.map(Math.round), [389, 389])
  })

  it("gives seat 9 alone the whole box", () => {
    const seats = [null, null, null, null, null, null, null, null, "nine"]
    const geometry = geometryOf(seats)
    assert.deepStrictEqual([geometry.columns.length, geometry.rows.length], [1, 1])
  })
})

/** An axis drawn: how many tracks, how much room per track, what an open one wants. */
const Axis = Schema.Struct({
  count: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 12 })),
  perTrack: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 900 })),
  want: Schema.Int.check(Schema.isBetween({ minimum: 56, maximum: 900 })),
  least: Schema.Int.check(Schema.isBetween({ minimum: 20, maximum: 140 })),
  first: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 11 })),
  second: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 11 })),
})
type Axis = typeof Axis.Type

const roomOf = (axis: Axis) => axis.count * (axis.least + axis.perTrack) + GAP * (axis.count - 1)

/** Where track `track` starts and ends among `tracks`. */
const spanOf = (tracks: ReadonlyArray<number>, track: number) => {
  const start = tracks.slice(0, track).reduce((sum, size) => sum + size + GAP, 0)
  return { start, end: start + (tracks[track] ?? 0) }
}

const CLOSE = 1e-6

describe("tracksOf", () => {
  it.prop(
    "(3) fills the room, keeps the least while it can, never shrinks an open track",
    [Axis],
    ([axis]) => {
      const room = roomOf(axis)
      const rest = tracksOf({ ...axis, room, opened: [] })
      for (const opened of [[axis.first % axis.count], [axis.first, axis.second]]) {
        const tracks = tracksOf({ ...axis, room, opened })
        const sum = tracks.reduce((all, size) => all + size, 0) + GAP * (axis.count - 1)
        assert.closeTo(sum, room, CLOSE)
        const each = (room - GAP * (axis.count - 1)) / axis.count
        if (each >= axis.least) {
          for (const size of tracks) assert.isAtLeast(size, axis.least - CLOSE)
        }
        for (const track of opened) {
          if (track < axis.count) {
            assert.isAtLeast(tracks[track] ?? 0, (rest[track] ?? 0) - CLOSE)
          }
        }
      }
    },
  )

  it.prop(
    "(4) opens a tile over the rectangle it had, from rest or from another open one",
    [Axis],
    ([axis]) => {
      const room = roomOf(axis)
      const track = axis.first % axis.count
      const before = [[], [axis.second % axis.count]]
      for (const opened of before) {
        const old = spanOf(tracksOf({ ...axis, room, opened }), track)
        const now = spanOf(tracksOf({ ...axis, room, opened: [track] }), track)
        assert.isAtMost(now.start, old.start + CLOSE)
        assert.isAtLeast(now.end, old.end - CLOSE)
      }
    },
  )
})
