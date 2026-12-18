import { isPaused, type Session } from "./Session.ts"

/**
 * Until when Claude refuses everything: the latest `until` among the sessions whose turn waits for
 * its usage limit and whose reset is still to come, and how many of them wait. The week of one
 * model (`window: "model"`) is left out: it refuses that model only, not my other sessions.
 * `null` when none waits. Never read from a number or an event alone: only real pauses say that
 * the limit is reached.
 */
export const reachedOf = (
  sessions: ReadonlyArray<Pick<Session, "status" | "pause">>,
  now: number,
): { readonly until: number; readonly paused: number } | null => {
  let until = 0
  let paused = 0
  for (const session of sessions) {
    const pause = session.pause
    if (!isPaused(session) || pause === undefined || pause === null) continue
    if (pause.window === "model" || pause.until <= now) continue
    paused++
    until = Math.max(until, pause.until)
  }
  return paused === 0 ? null : { until, paused }
}
