/**
 * When an instance of a data source reads next: an interval per pace (hot when a page of Daive
 * is shown, warm when pages are open but hidden, idle when none is), doubled after each failure
 * in a row, never more than `MAX_BACKOFF_MS`. Pure, so that the scheduler's arithmetic is tested
 * without a clock.
 */

/** An instance that says nothing reads every minute while a page of Daive is shown. */
export const DEFAULT_EVERY_MS = 60_000

/** Pages of Daive open, none shown: a read every 3 min at most. */
export const WARM_EVERY_MS = 3 * 60_000

/** No page of Daive open: a read every 10 min at most. */
export const IDLE_EVERY_MS = 10 * 60_000

/** An instance that keeps failing still tries again at least every half hour. */
export const MAX_BACKOFF_MS = 30 * 60_000

/**
 * A page that has not said where it stands for this long is gone: a page says it again every
 * minute, and one that closes may not have the time to say so.
 */
export const PRESENCE_TTL_MS = 3 * 60_000

/** How much the person looks at Daive now: what sets the interval of every instance's reads. */
export type Pace = "hot" | "warm" | "idle"

/** What an open page of Daive last said of itself, and when. */
export interface PagePresence {
  readonly presence: "visible" | "hidden"
  readonly at: number
}

/** The pace at `now`: hot when a page is shown, warm when pages are open, idle otherwise. */
export const paceOf = (pages: Iterable<PagePresence>, now: number): Pace => {
  let pace: Pace = "idle"
  for (const page of pages) {
    if (now - page.at > PRESENCE_TTL_MS) continue
    if (page.presence === "visible") return "hot"
    pace = "warm"
  }
  return pace
}

/** An instance's interval at each pace, in milliseconds. */
export type Intervals = Readonly<Record<Pace, number>>

/**
 * The intervals of an instance from what it asks (`everyMs`): hot is what it asks, else a minute;
 * warm and idle are 3 and 10 min. A pace never reads more often than a warmer one: an instance
 * slower than 10 min is never slowed down.
 */
export const intervalsOf = (everyMs?: number): Intervals => {
  const hot = Math.max(1, everyMs ?? DEFAULT_EVERY_MS)
  const warm = Math.max(hot, WARM_EVERY_MS)
  const idle = Math.max(warm, IDLE_EVERY_MS)
  return { hot, warm, idle }
}

/**
 * How long to wait before the next read: `every` after a success, `every × 2^failures` after
 * `failures` failures in a row, capped at `MAX_BACKOFF_MS` (or at `every`, when an instance asks
 * for a longer interval than the cap).
 */
export const delayAfter = (every: number, failures: number): number => {
  const base = Math.max(1, every)
  if (failures <= 0) return base
  const cap = Math.max(base, MAX_BACKOFF_MS)
  // 2^31 already passes any cap: no need to compute larger powers.
  return Math.min(base * 2 ** Math.min(failures, 31), cap)
}

/** Where an instance stands between reads: what the scheduler folds after each one. */
export interface Cadence {
  /** Failures in a row since the last success. */
  readonly failures: number
  /** When the first of those failures happened, `null` after a success. */
  readonly failingSince: number | null
  /** The last successful read. */
  readonly readAt: number | null
}

export const INITIAL_CADENCE: Cadence = { failures: 0, failingSince: null, readAt: null }

/** After a read that succeeded at `at`. */
export const afterSuccess = (_: Cadence, at: number): Cadence => ({
  failures: 0,
  failingSince: null,
  readAt: at,
})

/** After a read that failed at `at`: the failures add up, and `failingSince` keeps the first. */
export const afterFailure = (cadence: Cadence, at: number): Cadence => ({
  failures: cadence.failures + 1,
  failingSince: cadence.failingSince ?? at,
  readAt: cadence.readAt,
})

/**
 * When the next read is due, after the read that ended at `at`, at an `interval`: the interval
 * after a success, doubled per failure after failures.
 */
export const nextReadAt = (cadence: Cadence, interval: number, at: number): number =>
  at + delayAfter(interval, cadence.failures)

/**
 * When the next read is due after a read that ended at `at` and met a limit: the service asked to
 * wait `retryAfterMs`. The interval when it asked for less; never doubled, a limit is not a
 * failure.
 */
export const nextReadAfterLimit = (interval: number, retryAfterMs: number, at: number): number =>
  at + Math.max(Math.max(1, interval), retryAfterMs)

/** The shortest time between two rebuilds a plugin asks of its own store. */
export const REBUILD_EVERY_MS = 60_000

/**
 * When a plugin may have its store rebuilt again, after `rebuilds` it asked for, the last at
 * `lastAt`: at once the first time, then a minute after the last, doubled each time up to
 * `MAX_BACKOFF_MS`. A plugin whose rows do not read back with its own schema would otherwise
 * empty its store and read everything again without end.
 */
export const rebuildDueAt = (rebuilds: number, lastAt: number | null): number =>
  lastAt === null || rebuilds <= 0 ? 0 : lastAt + delayAfter(REBUILD_EVERY_MS, rebuilds - 1)
