import type { HourlyLimit } from "../../shared/model.ts"

/**
 * GitHub's hourly points, as its headers say them after each answer, and what may leave given what
 * is left. They are shared with everything that speaks to GitHub in my name (`gh`, Claude Code), so
 * Daive reads what GitHub says rather than keep a count of its own. Pure.
 */

/** What a server said last of the GraphQL points; a server without a limit says nothing. */
export interface Budget {
  readonly remaining: number
  readonly limit: number
  /** When the hour starts again, epoch milliseconds. */
  readonly resetAt: number
}

/** Under a fifth of the hour, the copy waits; under a twentieth, only a write leaves. */
export const SLOW_UNDER = 0.2
export const STOP_UNDER = 0.05

const numberOf = (value: string | undefined): number | null => {
  if (value === undefined || !/^\d+$/.test(value.trim())) return null
  return Number(value)
}

/** The GraphQL points an answer tells; `null` when it tells none (REST has a count of its own). */
export const budgetOf = (headers: Readonly<Record<string, string | undefined>>): Budget | null => {
  const resource = headers["x-ratelimit-resource"]
  if (resource !== undefined && resource !== "graphql") return null
  const remaining = numberOf(headers["x-ratelimit-remaining"])
  const limit = numberOf(headers["x-ratelimit-limit"])
  const reset = numberOf(headers["x-ratelimit-reset"])
  return remaining === null || limit === null || limit === 0 || reset === null
    ? null
    : { remaining, limit, resetAt: reset * 1000 }
}

/** Who asks for a read: the copy on its clock, or me (a page, a button, a script, Claude). */
export type Asker = "copy" | "me"

/** Until when a read asked by `asker` waits, epoch milliseconds; `null` when it may leave. */
export const waitOf = (budget: Budget | null, asker: Asker, now: number): number | null => {
  if (budget === null || budget.resetAt <= now) return null
  const left = budget.remaining / budget.limit
  return left < (asker === "copy" ? SLOW_UNDER : STOP_UNDER) ? budget.resetAt : null
}

/** What the pages say of the limit, once it is almost used. */
export const hourlyLimitOf = (budget: Budget | null, now: number): HourlyLimit | null => {
  if (budget === null || waitOf(budget, "copy", now) === null) return null
  return { resetAt: budget.resetAt, spent: waitOf(budget, "me", now) !== null }
}

/** How long a limit without a time holds the reads: a minute, then twice as long each time. */
export const HOLD_MS = 60_000
export const holdOf = (times: number): number => Math.min(HOLD_MS * 2 ** times, 60 * 60_000)
