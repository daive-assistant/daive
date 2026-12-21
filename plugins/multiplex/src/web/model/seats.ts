import { fits, geometryOf } from "./cells.ts"
import { KEPT_ENTRIES, lastOf, type Wall } from "./wall.ts"

/** What a tile tells, the same words as everywhere in Daive (`StateMark`). */
export type TileState = "working" | "needsMe" | "waiting" | "done" | "failed" | "stopped"

/** What the seating reads of a tile: who, in what state, since and until when. */
export interface Tile {
  /** `"session:<id>"` or `"run:<id>"`. */
  readonly id: string
  /** Aggregated over its tree. */
  readonly state: TileState
  readonly startedAt: number
  readonly endedAt: number | null
  /** Asleep, or `waiting` with nothing at work under it; `null` otherwise. */
  readonly idleSince: number | null
}

/** How long an ended tile stays once I saw it. */
export const LINGER = 10 * 60_000
/** How long an ended tile stays when I never saw it. */
export const KEPT = 4 * 3_600_000
/** How long a tile waits on something else than me before it gives its seat back. */
export const DOZE = 10 * 60_000

/** When `tile` is due to leave the wall (`Infinity`: not while it lives). Pure. */
export const leavesAt = (wall: Wall, tile: Tile): number => {
  if (tile.endedAt === null) {
    return tile.idleSince === null ? Number.POSITIVE_INFINITY : tile.idleSince + DOZE
  }
  const seen = tile.endedAt < wall.since ? tile.endedAt : (wall.seen[tile.id] ?? -1)
  return seen >= tile.endedAt ? seen + LINGER : tile.endedAt + KEPT
}

/** Whether `tile` has its place at `now`. What needs me, and what is open, always has. Pure. */
export const belongs = (wall: Wall, tile: Tile, now: number, open: ReadonlySet<string>): boolean =>
  tile.state === "needsMe" ||
  open.has(tile.id) ||
  (!wall.off.includes(tile.id) && now < leavesAt(wall, tile))

/** The nearest time after `now` a tile is due to leave, for the one timer; `null`: none. Pure. */
export const nextChangeAt = (
  wall: Wall,
  tiles: ReadonlyArray<Tile>,
  now: number,
): number | null => {
  let next: number | null = null
  for (const tile of tiles) {
    const at = leavesAt(wall, tile)
    if (at > now && Number.isFinite(at) && (next === null || at < next)) next = at
  }
  return next
}

/** The wall once seated, and who waits for calm to come in. */
export interface Seating {
  readonly wall: Wall
  /** Who waits for calm to come in: taking a seat now would change the geometry. */
  readonly door: ReadonlyArray<string>
}

const without = <A>(record: Readonly<Record<string, A>>, key: string): Record<string, A> => {
  const rest: Record<string, A> = { ...record }
  delete rest[key]
  return rest
}

/**
 * The wall once `tiles` live. `still`: I am using it: nobody leaves, no track opens; a newcomer
 * takes only a seat that fits. Who comes back takes the seat it had if it is free; the others a
 * hole, else the seat after the last. Deterministic: the same tiles, in any order, the same wall.
 * Pure.
 */
export const seat = (
  wall: Wall,
  tiles: ReadonlyArray<Tile>,
  at: { readonly now: number; readonly still: boolean; readonly open: ReadonlySet<string> },
): Seating => {
  const here = tiles
    .filter((tile) => belongs(wall, tile, at.now, at.open))
    .toSorted((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const ids = new Set(here.map((tile) => tile.id))
  const still = at.still && wall.seats.some((id) => id !== null)
  const was: Record<string, number> = { ...wall.was }
  const seats: Array<string | null> = wall.seats.map((id, index) => {
    if (id === null || still || ids.has(id)) return id
    delete was[id]
    was[id] = index
    return null
  })
  if (!still) while (seats.length > 0 && seats.at(-1) === null) seats.pop()
  const geometry = geometryOf(seats)
  const place = (id: string, index: number) => {
    while (seats.length <= index) seats.push(null)
    seats[index] = id
    delete was[id]
  }
  const seated = new Set(seats.filter((id): id is string => id !== null))
  const newcomers = here.filter(({ id }) => !seated.has(id))
  const rest: Array<string> = []
  // First those who had a seat: back to it if it is free.
  for (const { id } of newcomers) {
    const old = was[id]
    const free = old !== undefined && (seats[old] ?? null) === null
    if (free && (!still || fits(old, geometry))) place(id, old)
    else rest.push(id)
  }
  // Then the others: a hole, else after the last.
  const door: Array<string> = []
  for (const id of rest) {
    const holes = seats.flatMap((one, index) => (one === null ? [index] : []))
    const index = (still ? holes.find((hole) => fits(hole, geometry)) : holes[0]) ?? seats.length
    if (still && !fits(index, geometry)) {
      door.push(id)
      continue
    }
    place(id, index)
  }
  const needs = new Set(here.filter((tile) => tile.state === "needsMe").map((tile) => tile.id))
  return {
    wall: {
      ...wall,
      seats,
      was: lastOf(was, KEPT_ENTRIES),
      off: wall.off.filter((id) => !needs.has(id)).slice(-KEPT_ENTRIES),
    },
    door,
  }
}

/**
 * `id` takes seat `seat` (from 0); who sat there takes the seat `id` had. An empty seat is
 * allowed. A node that has no seat changes nothing. Pure.
 */
export const swapped = (wall: Wall, id: string, seat: number): Wall => {
  const from = wall.seats.indexOf(id)
  if (from === -1 || from === seat || seat < 0) return wall
  const seats = [...wall.seats]
  while (seats.length <= seat) seats.push(null)
  const other = seats[seat] ?? null
  seats[seat] = id
  seats[from] = other
  return { ...wall, seats }
}

/** `id` taken off the wall until it needs me: its seat empty, kept in `was`. Pure. */
export const takenOff = (wall: Wall, id: string): Wall => {
  const from = wall.seats.indexOf(id)
  return {
    ...wall,
    seats: from === -1 ? wall.seats : wall.seats.map((one) => (one === id ? null : one)),
    was: from === -1 ? wall.was : lastOf({ ...without(wall.was, id), [id]: from }, KEPT_ENTRIES),
    off: [...wall.off.filter((one) => one !== id), id].slice(-KEPT_ENTRIES),
  }
}

/** `id` back on the wall: it takes its seat again at the next calm. Pure. */
export const putBack = (wall: Wall, id: string): Wall =>
  wall.off.includes(id) ? { ...wall, off: wall.off.filter((one) => one !== id) } : wall

/** I opened, held or answered `id` at `now`: it leaves `LINGER` after, once ended. Pure. */
export const looked = (wall: Wall, id: string, now: number): Wall => ({
  ...wall,
  seen: lastOf({ ...without(wall.seen, id), [id]: now }, KEPT_ENTRIES),
})
