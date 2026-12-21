import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { fits, geometryOf } from "./cells.ts"
import {
  belongs,
  KEPT,
  LINGER,
  leavesAt,
  looked,
  nextChangeAt,
  putBack,
  seat,
  swapped,
  type Tile,
  type TileState,
  takenOff,
} from "./seats.ts"
import { decodeWall, emptyWall, encodeWall, firstSeats, type Wall } from "./wall.ts"

const Small = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 15 }))
const Seat = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 24 }))
const Time = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 20_000_000 }))

const DrawnTile = Schema.Struct({
  state: Schema.Literals(["working", "needsMe", "waiting", "done", "failed", "stopped"]),
  startedAt: Time,
  endedAt: Schema.NullOr(Time),
  idleSince: Schema.NullOr(Time),
})
type DrawnTile = typeof DrawnTile.Type

const DrawnWall = Schema.Struct({
  since: Time,
  seats: Schema.Array(Schema.NullOr(Small)).check(Schema.isMaxLength(20)),
  was: Schema.Array(Schema.Struct({ node: Small, seat: Seat })).check(Schema.isMaxLength(16)),
  seen: Schema.Array(Schema.Struct({ node: Small, at: Time })).check(Schema.isMaxLength(16)),
  off: Schema.Array(Small).check(Schema.isMaxLength(8)),
})
type DrawnWall = typeof DrawnWall.Type

const Drawn = Schema.Struct({
  wall: DrawnWall,
  tiles: Schema.Array(DrawnTile).check(Schema.isMaxLength(16)),
  now: Time,
  open: Schema.Array(Small).check(Schema.isMaxLength(2)),
  seed: Schema.Int,
})
type Drawn = typeof Drawn.Type

const node = (index: number) => `session:n${index}`

/** The tiles drawn, each its own node; a working one has ended nothing. */
const tilesOf = (drawn: ReadonlyArray<DrawnTile>): ReadonlyArray<Tile> =>
  drawn.map((one, index) => ({
    id: node(index),
    state: one.state,
    startedAt: one.startedAt,
    endedAt: one.state === "working" || one.state === "needsMe" ? null : one.endedAt,
    idleSince: one.state === "waiting" ? one.idleSince : null,
  }))

/** The wall drawn: a node seated twice keeps its first seat, one old seat per node. */
const wallOf = (drawn: DrawnWall): Wall => {
  const was: Record<string, number> = {}
  const taken = new Set<number>()
  for (const one of drawn.was) {
    if (taken.has(one.seat)) continue
    taken.add(one.seat)
    was[node(one.node)] = one.seat
  }
  return {
    version: 1,
    since: drawn.since,
    seats: firstSeats(drawn.seats.map((one) => (one === null ? null : node(one)))),
    was,
    seen: Object.fromEntries(drawn.seen.map((one) => [node(one.node), one.at])),
    off: [...new Set(drawn.off.map(node))],
  }
}

const shuffled = <A>(all: ReadonlyArray<A>, seed: number): ReadonlyArray<A> => {
  const copy = [...all]
  let state = Math.abs(seed % 1_000_000) + 1
  for (let at = copy.length - 1; at > 0; at--) {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    const other = state % (at + 1)
    const kept = copy[at] as A
    copy[at] = copy[other] as A
    copy[other] = kept
  }
  return copy
}

const setUp = (drawn: Drawn) => ({
  wall: wallOf(drawn.wall),
  tiles: tilesOf(drawn.tiles),
  open: new Set(drawn.open.map(node)),
  now: drawn.now,
})

const seated = (wall: Wall) => wall.seats.filter((id): id is string => id !== null)

describe("the seats", () => {
  it.prop(
    "(6) seats once and for all, whatever the order, never a node twice",
    [Drawn],
    ([drawn]) => {
      const { wall, tiles, open, now } = setUp(drawn)
      const once = seat(wall, tiles, { now, still: false, open })
      const twice = seat(once.wall, tiles, { now, still: false, open })
      assert.deepStrictEqual(twice.wall, once.wall)
      const other = seat(wall, shuffled(tiles, drawn.seed), { now, still: false, open })
      assert.deepStrictEqual(other.wall, once.wall)
      const ids = seated(once.wall)
      assert.strictEqual(new Set(ids).size, ids.length)
    },
  )

  it("reads a wall where a node is seated twice with its first seat only", () => {
    const stored = encodeWall({ ...emptyWall(0), seats: ["a", "b", "a", null, "b"] })
    assert.deepStrictEqual(decodeWall(stored, 5).seats, ["a", "b", null, null, null])
  })

  it("reads what it cannot as an empty wall, without a word", () => {
    assert.deepStrictEqual(decodeWall("{", 7), emptyWall(7))
    assert.deepStrictEqual(decodeWall(JSON.stringify({ version: 2 }), 7), emptyWall(7))
    assert.deepStrictEqual(decodeWall(null, 7), emptyWall(7))
  })

  it.prop(
    "(7) while I use it, moves no seated node, keeps its tracks, and lets the others wait at the door",
    [Drawn],
    ([drawn]) => {
      const { wall, tiles, open, now } = setUp(drawn)
      if (!wall.seats.some((id) => id !== null)) return
      const { wall: after, door } = seat(wall, tiles, { now, still: true, open })
      wall.seats.forEach((id, index) => {
        if (id !== null) assert.strictEqual(after.seats[index], id)
      })
      assert.deepStrictEqual(geometryOf(after.seats), geometryOf(wall.seats))
      for (const tile of tiles) {
        if (belongs(wall, tile, now, open)) {
          assert.isTrue(after.seats.includes(tile.id) || door.includes(tile.id), tile.id)
        }
      }
    },
  )

  it.prop(
    "(8) seats what needs me, even taken off, and keeps what is open",
    [Drawn, Schema.Boolean],
    ([drawn, still]) => {
      const { wall, tiles, open, now } = setUp(drawn)
      const { wall: after, door } = seat(wall, tiles, { now, still, open })
      for (const tile of tiles) {
        if (tile.state === "needsMe") {
          assert.isTrue(after.seats.includes(tile.id) || door.includes(tile.id))
          assert.isFalse(after.off.includes(tile.id))
        }
        if (open.has(tile.id) && wall.seats.includes(tile.id)) {
          assert.isTrue(after.seats.includes(tile.id))
        }
      }
    },
  )

  it.prop(
    "(9) gives a node that comes back the seat it had, when it is free",
    [Drawn, Schema.Boolean],
    ([drawn, still]) => {
      const { wall, tiles, open, now } = setUp(drawn)
      const calm = still && wall.seats.some((id) => id !== null)
      const geometry = geometryOf(wall.seats)
      const { wall: after } = seat(wall, tiles, { now, still, open })
      for (const tile of tiles) {
        const old = wall.was[tile.id]
        if (old === undefined || wall.seats.includes(tile.id)) continue
        if (!belongs(wall, tile, now, open) || (wall.seats[old] ?? null) !== null) continue
        if (calm && !fits(old, geometry)) continue
        assert.strictEqual(after.seats[old], tile.id)
      }
    },
  )

  it.prop("(10) lets a tile leave only once it ended, seen or not", [Drawn], ([drawn]) => {
    const { wall, tiles, now } = setUp(drawn)
    for (const tile of tiles) {
      const at = leavesAt(wall, tile)
      if (tile.endedAt === null && tile.idleSince === null) {
        assert.strictEqual(at, Number.POSITIVE_INFINITY)
        continue
      }
      if (tile.endedAt === null) continue
      const seen = wall.seen[tile.id]
      if (tile.endedAt >= wall.since && (seen === undefined || seen < tile.endedAt)) {
        assert.strictEqual(at, tile.endedAt + KEPT)
      }
      if (tile.endedAt >= wall.since && seen !== undefined && seen >= tile.endedAt) {
        assert.strictEqual(at, seen + LINGER)
      }
    }
    const due = tiles
      .map((tile) => leavesAt(wall, tile))
      .filter((at) => at > now && Number.isFinite(at))
    assert.strictEqual(nextChangeAt(wall, tiles, now), due.length === 0 ? null : Math.min(...due))
  })
})

const tile = (
  id: string,
  state: TileState,
  startedAt: number,
  endedAt: number | null = null,
): Tile => ({
  id,
  state,
  startedAt,
  endedAt,
  idleSince: null,
})

describe("the wall by hand", () => {
  it("seats the fifth arrival without moving the first four", () => {
    const four = [0, 1, 2, 3].map((n) => tile(`session:${n}`, "working", n))
    const first = seat(emptyWall(0), four, { now: 10, still: false, open: new Set() }).wall
    const fifth = seat(first, [...four, tile("session:4", "working", 4)], {
      now: 11,
      still: false,
      open: new Set(),
    }).wall
    assert.deepStrictEqual(fifth.seats.slice(0, 4), first.seats)
    assert.strictEqual(fifth.seats[4], "session:4")
  })

  it("leaves seat 9 alone once the eight others are taken off", () => {
    const nine = [...Array(9).keys()].map((n) => tile(`session:${n}`, "working", n))
    let wall = seat(emptyWall(0), nine, { now: 1, still: false, open: new Set() }).wall
    for (const n of [...Array(8).keys()]) wall = takenOff(wall, `session:${n}`)
    wall = seat(wall, nine, { now: 2, still: false, open: new Set() }).wall
    assert.deepStrictEqual(seated(wall), ["session:8"])
    assert.strictEqual(wall.seats.indexOf("session:8"), 8)
    const geometry = geometryOf(wall.seats)
    assert.deepStrictEqual([geometry.columns.length, geometry.rows.length], [1, 1])
  })

  it("brings back what was taken off once it needs me, and what I put back", () => {
    const two = [tile("session:a", "working", 0), tile("session:b", "working", 1)]
    let wall = seat(emptyWall(0), two, { now: 1, still: false, open: new Set() }).wall
    wall = takenOff(wall, "session:a")
    wall = seat(wall, two, { now: 2, still: false, open: new Set() }).wall
    assert.deepStrictEqual(seated(wall), ["session:b"])
    const asks = [tile("session:a", "needsMe", 0), two[1] as Tile]
    const back = seat(wall, asks, { now: 3, still: false, open: new Set() }).wall
    assert.strictEqual(back.seats[0], "session:a")
    assert.deepStrictEqual(back.off, [])
    const putAgain = seat(putBack(wall, "session:a"), two, {
      now: 3,
      still: false,
      open: new Set(),
    })
    assert.strictEqual(putAgain.wall.seats[0], "session:a")
  })

  it("swaps two seats, or moves a node to an empty one", () => {
    const wall = { ...emptyWall(0), seats: ["a", "b", null] }
    assert.deepStrictEqual(swapped(wall, "a", 1).seats, ["b", "a", null])
    assert.deepStrictEqual(swapped(wall, "a", 3).seats, [null, "b", null, "a"])
    assert.strictEqual(swapped(wall, "z", 1), wall)
  })

  it("lets an ended tile I looked at go LINGER after", () => {
    const wall = looked(emptyWall(0), "session:a", 500)
    assert.strictEqual(leavesAt(wall, tile("session:a", "done", 0, 100)), 500 + LINGER)
    assert.strictEqual(leavesAt(wall, tile("session:b", "done", 0, 100)), 100 + KEPT)
    // What ended before the wall was made counts as seen at its end.
    const later = { ...emptyWall(1000) }
    assert.strictEqual(leavesAt(later, tile("session:c", "done", 0, 100)), 100 + LINGER)
  })
})
