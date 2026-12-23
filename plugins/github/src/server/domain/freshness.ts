import type { PullRequest } from "../../shared/model.ts"
import type { Glimpse } from "./answers.ts"

/**
 * What a read of the copy reads again of each pull request. A search gives a glimpse of each, which
 * costs little; its whole read is made only when that glimpse moved, and now and then: while its
 * checks run (which one is over does not move the glimpse), and within the hour for the rest, which
 * catches what moves without it (a rule of the branch). Pure.
 */

export const REREAD_GOING_MS = 10 * 60_000
export const REREAD_MS = 60 * 60_000

/**
 * What a search says of a pull request that its whole read depends on: a push, a comment, a label
 * or a review moves `updatedAt`; the checks, the threads resolved and whether it merges move apart
 * from it. While GitHub computes whether it merges (`UNKNOWN`), what `before` said stands: the
 * pull request is read again once GitHub knows, if it changed.
 */
export const glimpseOf = (raw: Glimpse, before: string | null = null): string => {
  const known = before === null ? null : partsOf(before)
  return JSON.stringify([
    raw.mergeable === "UNKNOWN" ? (known?.[0] ?? raw.mergeable) : raw.mergeable,
    raw.mergeStateStatus === "UNKNOWN"
      ? (known?.[1] ?? raw.mergeStateStatus)
      : raw.mergeStateStatus,
    raw.updatedAt,
    raw.headRefOid,
    raw.isDraft,
    raw.reviewDecision,
    raw.reviewThreads?.totalCount ?? 0,
    (raw.reviewThreads?.nodes ?? []).filter((thread) => thread?.isResolved === true).length,
    (raw.commits?.nodes ?? [])[0]?.commit.statusCheckRollup?.state ?? null,
  ])
}

const partsOf = (glimpse: string): ReadonlyArray<unknown> | null => {
  try {
    const parts: unknown = JSON.parse(glimpse)
    return Array.isArray(parts) ? parts : null
  } catch {
    return null
  }
}

/** Checks that are not over, or a merge GitHub is computing: it moves on its own. */
export const isGoing = (pr: Pick<PullRequest, "awaitedChecks" | "settled">): boolean =>
  pr.awaitedChecks.length > 0 || !pr.settled

/** What the store kept of a pull request's last whole read. */
export interface KeptRead {
  /** Its glimpse in the searches then (`glimpseOf`). */
  readonly glimpse: string
  readonly going: boolean
  /** When it was read whole, epoch milliseconds. */
  readonly at: number
}

/** Whether a pull request a search gives can keep its last whole read. `asked`: I asked now. */
export const canKeep = (input: {
  readonly kept: KeptRead | undefined
  readonly glimpse: string
  readonly asked: boolean
  readonly now: number
}): boolean => {
  const { kept, now } = input
  if (kept === undefined || kept.glimpse !== input.glimpse) return false
  if (kept.going && input.asked) return false
  return now - kept.at < (kept.going ? REREAD_GOING_MS : REREAD_MS)
}
