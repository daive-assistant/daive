/**
 * The gate of the sessions' turns: beyond `Preferences.sessions.atOnce` processes that work, a turn
 * that would start waits for a place. Pure, so that the server and a test read the same rule.
 *
 * What never waits is not asked here: a turn the body of a live run sends, the resume of a live
 * run's paused turn, one Claude Code starts by itself, the "continue" of a request I answered, and
 * Start now.
 */

/** A session whose turn waits for a place. */
export interface TurnWaiting {
  readonly id: string
  /** Since when it waits: its first queued message, or the pause its turn resumes from. */
  readonly since: number
  /** Whether the turn is mine: my message, or the resume of a paused turn of a session I hold. */
  readonly mine: boolean
}

/**
 * The session whose turn starts now, `null` when none: mine first, then the oldest. One that is not
 * mine (a plugin's message, the paused turn of a plugin's session outside a run) starts only if a
 * place is still free after it: one place is always mine.
 */
export const nextTurn = (
  waiting: ReadonlyArray<TurnWaiting>,
  working: number,
  atOnce: number,
): string | null => {
  const [first] = waiting.toSorted(
    (a, b) =>
      (a.mine === b.mine ? 0 : a.mine ? -1 : 1) ||
      a.since - b.since ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )
  if (first === undefined) return null
  const free = atOnce - working
  return free >= (first.mine ? 1 : 2) ? first.id : null
}
