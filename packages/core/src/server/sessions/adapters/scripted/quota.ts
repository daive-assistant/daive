import { QuotaWindow } from "@daive/sdk/contracts"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** The five hours of a session's window, in minutes. */
const SESSION_MINUTES = 300

/**
 * My plan's limits at `now`, as a plan moves: the session's opens at `since` (when the scripted
 * Claude Code was made), climbs and starts again every five hours (a point every three minutes),
 * never past 99 %; the week's and Fable's, nearer their limit, stay (the week at 64 %, Fable's at
 * 91 %, in red). `reachedUntil` later than `now`: the session's is reached (100 %) and starts again
 * then (`SandboxControl.setQuota`). Opened when the app starts, the session's window stays far
 * below any share a test's work yields at, whatever the hour the test runs.
 */
export const quotaAt = (
  now: number,
  reachedUntil: number | null = null,
  since = 0,
): ReadonlyArray<QuotaWindow> => {
  const elapsed = Math.floor(Math.max(0, now - since) / MINUTE)
  const minutes = elapsed % SESSION_MINUTES
  const nextWeek = (Math.floor(now / DAY) + 3) * DAY + 9 * HOUR
  const resetsAt = since + (elapsed - minutes + SESSION_MINUTES) * MINUTE
  const reached = reachedUntil !== null && reachedUntil > now
  return [
    new QuotaWindow({
      kind: "session",
      model: null,
      utilization: reached ? 100 : Math.floor(minutes / 3),
      resetsAt: reached ? reachedUntil : resetsAt,
    }),
    new QuotaWindow({ kind: "week", model: null, utilization: 64, resetsAt: nextWeek }),
    new QuotaWindow({ kind: "model", model: "Fable", utilization: 91, resetsAt: nextWeek }),
  ]
}
