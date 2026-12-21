import { Option, Schema } from "effect"

/** Where the wall is kept, for every window of this browser. */
export const WALL_KEY = "daive.multiplex.wall"

/** Where a tab keeps that it follows (`"1"`), for itself alone. */
export const FOLLOW_KEY = "daive.multiplex.follow"

/** How many entries `was`, `seen` and `off` keep: the last ones. */
export const KEPT_ENTRIES = 200

/**
 * The wall as this browser keeps it: who has which seat, nothing else (no title, no text).
 * `seats[0]` is seat 1; a node is `"session:<id>"` or `"run:<id>"`.
 */
export const Wall = Schema.Struct({
  version: Schema.Literal(1),
  /** When this wall was made: what ended before counts as seen at its end. */
  since: Schema.Number,
  /** `null`: an empty seat. */
  seats: Schema.Array(Schema.NullOr(Schema.String)),
  /** The seat a node had when it left, taken back if free; the last 200. */
  was: Schema.Record(Schema.String, Schema.Int),
  /** When I last opened, held or answered a node; the last 200. */
  seen: Schema.Record(Schema.String, Schema.Number),
  /** What I took off the wall, until it needs me; the last 200. */
  off: Schema.Array(Schema.String),
})
export type Wall = typeof Wall.Type

/** A wall made at `now`, with nobody seated. */
export const emptyWall = (now: number): Wall => ({
  version: 1,
  since: now,
  seats: [],
  was: {},
  seen: {},
  off: [],
})

const decode = Schema.decodeUnknownOption(Wall)

/** `seats` where a node seated twice keeps its first seat only. Pure. */
export const firstSeats = (seats: ReadonlyArray<string | null>): ReadonlyArray<string | null> => {
  const met = new Set<string>()
  return seats.map((id) => {
    if (id === null || met.has(id)) return null
    met.add(id)
    return id
  })
}

/**
 * The wall kept as `stored`. Unreadable or of another version: `emptyWall(now)`, without a
 * message. A node seated twice keeps its first seat. Pure.
 */
export const decodeWall = (stored: string | null, now: number): Wall => {
  if (stored === null) return emptyWall(now)
  let parsed: unknown
  try {
    parsed = JSON.parse(stored)
  } catch {
    return emptyWall(now)
  }
  return Option.match(decode(parsed), {
    onNone: () => emptyWall(now),
    onSome: (wall) => ({ ...wall, seats: firstSeats(wall.seats) }),
  })
}

/** The text the wall is kept as: the same wall, the same text. Pure. */
export const encodeWall = (wall: Wall): string => JSON.stringify(wall)

/** The last `count` entries of `record`, in the order they were written. Pure. */
export const lastOf = <A>(
  record: Readonly<Record<string, A>>,
  count: number,
): Readonly<Record<string, A>> => {
  const entries = Object.entries(record)
  return entries.length <= count ? record : Object.fromEntries(entries.slice(-count))
}
