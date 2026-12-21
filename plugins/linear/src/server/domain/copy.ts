import { CLOSED_TYPES, type CursorRow, type Issue, type Team } from "../../shared/model.ts"
import type { ChangeNode } from "./queries.ts"

/**
 * How the copy of Linear goes, as pure functions: which phase a read is in, the filter of the
 * copy, and what a change found asks for. `application/sync.ts` sends the queries.
 *
 * The copy is `(team ∈ teams OR assignee = me) AND (open OR closed less than 30 days ago)`: my
 * issues of other teams are in it.
 */

/** Pages of whole issues one read of the phase `copy` asks, 500 issues. */
export const COPY_PAGES = 10

/** Pages of changes one read of the phase `live` asks before it starts the copy again. */
export const CHANGES_PAGES = 8

/** The copy stops growing here: past it, it says it is cut. */
export const CUT_AT = 5_000

/** How far back a pass of changes reads before the last one began: a change seen twice is kept. */
export const OVERLAP_MS = 2 * 60_000

/** How often every issue of the copy is listed, to remove what the changes do not say. */
export const CHECK_EVERY_MS = 60 * 60_000

/** How often the teams, their states, the labels and the people are read again. */
export const ORGANIZATION_EVERY_MS = 10 * 60_000

/** How long a closed issue stays in the copy. */
export const CLOSED_FOR_MS = 30 * 86_400_000

/** What a read of `synced` does. */
export type Plan =
  /** No cursor, or a new start: who I am, the workspace, then my open issues. */
  | { readonly _tag: "Start" }
  /** Copying: pages from `after`. */
  | { readonly _tag: "Copy"; readonly after: string | null; readonly organization: boolean }
  /** Copied: the changes since `since`; `check`, every issue listed again. */
  | {
      readonly _tag: "Live"
      readonly since: string
      readonly check: boolean
      readonly organization: boolean
    }

/** The read's plan, from the cursor the store holds; `first`: this instance never read. */
export const planOf = (cursor: CursorRow | null, first: boolean, now: number): Plan => {
  if (cursor === null || first) return { _tag: "Start" }
  const organization = now - cursor.organizationAt >= ORGANIZATION_EVERY_MS
  if (cursor.phase === "copy") return { _tag: "Copy", after: cursor.after, organization }
  const through = Date.parse(cursor.through)
  return {
    _tag: "Live",
    since: new Date((Number.isNaN(through) ? now : through) - OVERLAP_MS).toISOString(),
    check: now - cursor.checkedAt >= CHECK_EVERY_MS,
    organization,
  }
}

/**
 * The teams the copy reads: those the settings name (by key, any case), else those I am a member
 * of.
 */
export const copiedTeamsOf = (
  named: ReadonlyArray<string>,
  teams: ReadonlyArray<Team>,
  mine: ReadonlyArray<string>,
): ReadonlyArray<Team> => {
  const keys = named.map((key) => key.toUpperCase())
  return keys.length > 0
    ? teams.filter((team) => keys.includes(team.key.toUpperCase()))
    : teams.filter((team) => mine.includes(team.id))
}

const OPEN = { state: { type: { nin: [...CLOSED_TYPES] } } }
const MINE = { assignee: { isMe: { eq: true } } }

const closedSince = (now: number) => new Date(now - CLOSED_FOR_MS).toISOString()

/** Linear's filter of the copy, for `CopyIssues` and `IssueIds`. */
export const copyFilterOf = (teamIds: ReadonlyArray<string>, now: number): unknown => ({
  and: [
    { or: [{ team: { id: { in: [...teamIds] } } }, MINE] },
    {
      or: [
        OPEN,
        { completedAt: { gt: closedSince(now) } },
        { canceledAt: { gt: closedSince(now) } },
      ],
    },
  ],
})

/** Linear's filter of my open issues: what the first read gives, so the list is useful at once. */
export const MINE_FILTER: unknown = { and: [MINE, OPEN] }

/** Whether the copy keeps `issue`. */
export const isCopied = (issue: Issue, teamIds: ReadonlySet<string>, now: number): boolean =>
  (teamIds.has(issue.team.id) || issue.mine) &&
  (issue.closedAt === null ||
    !CLOSED_TYPES.includes(issue.state.type) ||
    Date.parse(issue.closedAt) > now - CLOSED_FOR_MS)

/** What a change Linear lists asks of the copy. */
export type ChangeWanted = "read" | "gone" | "nothing"

/**
 * A change: archived, it leaves the copy; one the copy holds, or one that may pass its filter
 * (my team's, or mine), is read in full unless the copy already has that version.
 */
export const changeWanted = (
  change: ChangeNode,
  input: {
    readonly teamIds: ReadonlySet<string>
    readonly me: string
    readonly held: Issue | undefined
  },
): ChangeWanted => {
  if (change.archivedAt !== null) return input.held === undefined ? "nothing" : "gone"
  const may = input.teamIds.has(change.team.id) || change.assignee?.id === input.me
  if (!may && input.held === undefined) return "nothing"
  return input.held?.updatedAt === change.updatedAt ? "nothing" : "read"
}

/**
 * The issues the copy holds whose blockers changed state among `read`: Linear does not touch their
 * `updatedAt`, so the copy carries the blocker's state to them itself. Those read again are theirs.
 */
export const carriedBlockers = (
  held: ReadonlyMap<string, Issue>,
  read: ReadonlyArray<Issue>,
): ReadonlyArray<Issue> => {
  const states = new Map(read.map((issue) => [issue.id, issue.state.type] as const))
  const carried: Array<Issue> = []
  for (const issue of held.values()) {
    if (states.has(issue.id)) continue
    let changed = false
    const blockers = issue.blockers.map((blocker) => {
      const now = states.get(blocker.id)
      if (now === undefined || now === blocker.stateType) return blocker
      changed = true
      return { ...blocker, stateType: now }
    })
    if (changed) carried.push({ ...issue, blockers })
  }
  return carried
}

// Linear's limits: 2,500 requests and 3,000,000 points an hour, per key.

/** What a key may ask in an hour, when Linear's headers do not say. */
export const REQUESTS_AN_HOUR = 2_500
export const POINTS_AN_HOUR = 3_000_000

/** Under this share left, of requests or of points, the plugin stops reading until the reset. */
export const SLOW_DOWN_UNDER = 0.2

/** How long to wait when Linear says it is low but not when it starts again. */
const PAUSE_WITHOUT_RESET_MS = 60_000

/** The limits as Linear's headers say them (`adapters/graphql.ts`). */
export interface LimitsHeard {
  readonly requestsRemaining: number | null
  readonly requestsLimit: number | null
  readonly requestsReset: number | null
  readonly complexityRemaining: number | null
  readonly complexityLimit: number | null
  readonly complexityReset: number | null
}

/**
 * Until when the regular reads wait, epoch ms, or `null` while more than a fifth of the requests
 * and of the points are left. A 429 is not this: the common gate holds it (`Retry-After`).
 */
export const pauseOf = (limits: LimitsHeard, now: number): number | null => {
  const low = (remaining: number | null, limit: number | null, fallback: number) =>
    remaining !== null && remaining < (limit ?? fallback) * SLOW_DOWN_UNDER
  const until = (reset: number | null) =>
    reset !== null && reset > now ? reset : now + PAUSE_WITHOUT_RESET_MS
  const ends = [
    ...(low(limits.requestsRemaining, limits.requestsLimit, REQUESTS_AN_HOUR)
      ? [until(limits.requestsReset)]
      : []),
    ...(low(limits.complexityRemaining, limits.complexityLimit, POINTS_AN_HOUR)
      ? [until(limits.complexityReset)]
      : []),
  ]
  return ends.length === 0 ? null : Math.max(...ends)
}
