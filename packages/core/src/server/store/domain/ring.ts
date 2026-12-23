import type { RowId } from "./rows.ts"

/**
 * What an instance was told to read again by a signal of its service (`DataSources.ring`), and
 * when it does. A signal says "read this again", never what changed, and may come in a burst: the
 * signals are gathered, so that a burst costs a read, never one each. Pure.
 */

/** Past this many rows, the whole instance is read rather than its rows one by one. */
export const ROWS_MAX = 10

/** How long the signals are gathered from the first one on, before what they name is read. */
export const RING_SETTLE_MS = 1_000

/** The shortest time from the end of a read of rows to the next one a signal brings. */
export const RING_ROWS_EVERY_MS = 5_000

/** The shortest time from the end of a whole read to the next one a signal brings. */
export const RING_WHOLE_EVERY_MS = 10_000

/** A row by its local kind and its id at its source. */
export interface RowAt {
  readonly kind: string
  readonly id: RowId
}

/** What the signals told an instance to read again, and that it has not read yet. */
export interface Rung {
  /** When the first of them came. */
  readonly since: number
  /** One of them named no row, or they named too many: the instance is read in whole. */
  readonly whole: boolean
  /** The rows they named, each once; none when it is read in whole. */
  readonly rows: ReadonlyArray<RowAt>
}

const keyOf = (row: RowAt): string => `${row.kind}\u0000${String(row.id)}`

/** `rows`, each once. */
export const distinctRows = (rows: Iterable<RowAt>): ReadonlyArray<RowAt> => {
  const byKey = new Map<string, RowAt>()
  for (const row of rows) if (!byKey.has(keyOf(row))) byKey.set(keyOf(row), row)
  return [...byKey.values()]
}

/** What a signal that came at `now` says: `rows` to read again, or none for the whole instance. */
export const rungOf = (rows: ReadonlyArray<RowAt> | null, now: number): Rung => ({
  since: now,
  whole: rows === null || rows.length === 0,
  rows: rows ?? [],
})

/** Two of them gathered into one. */
export const gathered = (rung: Rung | null, other: Rung): Rung => {
  const since = Math.min(rung?.since ?? other.since, other.since)
  const rows = distinctRows([...(rung?.rows ?? []), ...other.rows])
  return rung?.whole === true || other.whole || rows.length > ROWS_MAX
    ? { since, whole: true, rows: [] }
    : { since, whole: false, rows }
}

/**
 * When what was rung is read: once the signals are gathered, spaced out from the last read of the
 * same sort, and never while the service asks to wait (`limitedUntil`).
 */
export const ringDueAt = (input: {
  readonly since: number
  readonly whole: boolean
  /** When the last whole read ended. */
  readonly wholeAt: number
  /** When the last read of rows ended, `null` while there was none. */
  readonly rowsAt: number | null
  readonly limitedUntil: number | null
}): number =>
  Math.max(
    input.since + RING_SETTLE_MS,
    input.whole
      ? input.wholeAt + RING_WHOLE_EVERY_MS
      : input.rowsAt === null
        ? 0
        : input.rowsAt + RING_ROWS_EVERY_MS,
    input.limitedUntil ?? 0,
  )
