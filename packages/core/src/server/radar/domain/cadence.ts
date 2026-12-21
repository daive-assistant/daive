/**
 * When a folder is read again. Pure.
 *
 * - A hint (a session edited a file, or ran a command) reads it 3 s after the last one, at most
 *   once every 10 s; hints without end never push it more than 10 s past the first.
 * - Without a hint: every 60 s while it is awake (what I do in my terminal), every 10 min while
 *   it sleeps, every 5 min once it is slow (hints aside).
 * - A first finding reads it again 5 s later, to confirm it; so does a first clean reading of a
 *   collision shown.
 * - Never read yet: now.
 */
export const CADENCE = {
  hintDelay: 3_000,
  hintAtMost: 10_000,
  perFolder: 10_000,
  awake: 60_000,
  asleep: 600_000,
  slow: 300_000,
  confirm: 5_000,
} as const

export interface FolderClock {
  readonly lastCheck: number | null
  readonly firstHint: number | null
  readonly lastHint: number | null
  readonly confirmAt: number | null
}

export const NEW_CLOCK: FolderClock = {
  lastCheck: null,
  firstHint: null,
  lastHint: null,
  confirmAt: null,
}

/** When the folder is due. */
export const dueAt = (
  clock: FolderClock,
  awake: boolean,
  slow: boolean,
  cadence: typeof CADENCE = CADENCE,
): number => {
  if (clock.lastCheck === null) return 0
  if (slow) return clock.lastCheck + cadence.slow
  let due = clock.lastCheck + (awake ? cadence.awake : cadence.asleep)
  if (clock.lastHint !== null) {
    const first = clock.firstHint ?? clock.lastHint
    const hinted = Math.min(clock.lastHint + cadence.hintDelay, first + cadence.hintAtMost)
    due = Math.min(due, Math.max(clock.lastCheck + cadence.perFolder, hinted))
  }
  if (clock.confirmAt !== null) due = Math.min(due, clock.confirmAt)
  return due
}

/** The clock after a hint at `at`. */
export const hinted = (clock: FolderClock, at: number): FolderClock => ({
  ...clock,
  firstHint: clock.firstHint ?? at,
  lastHint: at,
})

/** The clock after a reading at `at`; `confirm`: a first finding asks to be read again soon. */
export const checked = (
  at: number,
  confirm: boolean,
  cadence: typeof CADENCE = CADENCE,
): FolderClock => ({
  lastCheck: at,
  firstHint: null,
  lastHint: null,
  confirmAt: confirm ? at + cadence.confirm : null,
})
