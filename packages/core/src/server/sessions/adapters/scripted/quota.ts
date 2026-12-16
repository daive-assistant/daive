import { QuotaWindow } from "@daive/sdk/contracts"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** The five hours of a session's window, in minutes. */
const SESSION_MINUTES = 300

/**
 * My plan's limits at `now`, as a plan moves: the session's climbs and starts again every five
 * hours (a point every three minutes); the week's and Fable's, nearer
 * their limit, stay (the week at 64 %, Fable's at 91 %, in red).
 */
export const quotaAt = (now: number): ReadonlyArray<QuotaWindow> => {
  const minutes = Math.floor(now / MINUTE) % SESSION_MINUTES
  const nextWeek = (Math.floor(now / DAY) + 3) * DAY + 9 * HOUR
  const resetsAt = (Math.floor(now / MINUTE) - minutes + SESSION_MINUTES) * MINUTE
  return [
    new QuotaWindow({
      kind: "session",
      model: null,
      utilization: Math.floor(minutes / 3),
      resetsAt,
    }),
    new QuotaWindow({ kind: "week", model: null, utilization: 64, resetsAt: nextWeek }),
    new QuotaWindow({ kind: "model", model: "Fable", utilization: 91, resetsAt: nextWeek }),
  ]
}
