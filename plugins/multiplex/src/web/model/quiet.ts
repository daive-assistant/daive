/** How long a tile at work says nothing new before it says `quiet`. */
export const QUIET = 120_000

const MINUTE = 60_000

/**
 * How long a tile at work that last moved at `movedAt` has been quiet at `now`, in whole minutes
 * (as milliseconds, for `Formatters.duration`); `null` while it moved less than `QUIET` ago. Pure.
 */
export const quietFor = (movedAt: number, now: number): number | null => {
  const still = now - movedAt
  return still < QUIET ? null : Math.floor(still / MINUTE) * MINUTE
}

/** The first time after `now` when `quietFor(movedAt, …)` says something else. Pure. */
export const quietChangesAt = (movedAt: number, now: number): number => {
  const still = now - movedAt
  return still < QUIET ? movedAt + QUIET : movedAt + (Math.floor(still / MINUTE) + 1) * MINUTE
}

/**
 * What every tile followed says at `now` (only the quiet ones, by their id) and when that next
 * changes (`null`: never, nothing is followed), for the wall's one quiet timer. Pure.
 */
export const quietAt = (
  moved: ReadonlyMap<string, number>,
  now: number,
): { readonly quiet: ReadonlyMap<string, number>; readonly next: number | null } => {
  const quiet = new Map<string, number>()
  let next: number | null = null
  for (const [id, movedAt] of moved) {
    const value = quietFor(movedAt, now)
    if (value !== null) quiet.set(id, value)
    const at = quietChangesAt(movedAt, now)
    if (next === null || at < next) next = at
  }
  return { quiet, next }
}
