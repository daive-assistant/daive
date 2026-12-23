import type { DataSourceStatus, RemoteFailure, Text } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { Cause, Option, Predicate } from "effect"
import type { Check, Discussion, PullRequest, PullRequestCommit } from "../../shared/model.ts"
import { type PullRequestTab, pullRequestRoute, type Reference } from "../../shared/reference.ts"

/**
 * What the pages of a pull request and of an issue say: which read is the newest, what a read
 * failed for; the checks, which of them hold it back; its discussions by filter; its commits by
 * day. Pure.
 */

// ——— The route ———

/** The tabs the page shows: "changes" waits for the diff, and opens the overview meanwhile. */
export const DETAIL_TABS = ["overview", "commits", "checks"] as const
export type DetailTab = (typeof DETAIL_TABS)[number]

export const detailTabOf = (tab: PullRequestTab): DetailTab =>
  tab === "changes" ? "overview" : tab

/** The page of a pull request at one of its tabs: `/p/github/pr/<repository>/<n>[/<tab>]`. */
export const detailRouteOf = (ref: Reference, tab: DetailTab): string =>
  `${pullRequestRoute(ref)}${tab === "overview" ? "" : `/${tab}`}`

// ——— The reads ———

/**
 * The newest of the reads of the same thing: the store's, which follows its data sources, the one
 * read from GitHub when I asked for it, what a write answered. The latest wins; the first of
 * them on a tie.
 */
export const newestOf = <A extends { readonly readAt: number }>(
  ...reads: ReadonlyArray<A | null>
): A | null => {
  let newest: A | null = null
  for (const read of reads) {
    if (read !== null && (newest === null || read.readAt > newest.readAt)) newest = read
  }
  return newest
}

/**
 * What moves each time a data source of `owner` ends a read: the latest of their reads, `null`
 * before any. The page reads again from the store when it moves.
 */
export const readSignalOf = (
  statuses: ReadonlyArray<DataSourceStatus>,
  owner: string,
): number | null => {
  let latest: number | null = null
  for (const status of statuses) {
    if (status.owner !== owner || status.readAt === null) continue
    if (latest === null || status.readAt > latest) latest = status.readAt
  }
  return latest
}

/** Why a read failed: GitHub's reason when it gave one (`missing`…), and the sentence to show. */
export interface ReadFailure {
  readonly reason: RemoteFailure | null
  readonly message: Text
}

const isRemoteFailed = (
  error: unknown,
): error is { readonly reason: RemoteFailure; readonly message: Text } =>
  Predicate.hasProperty(error, "_tag") &&
  error._tag === "RemoteFailed" &&
  Predicate.hasProperty(error, "reason") &&
  typeof error.reason === "string" &&
  Predicate.hasProperty(error, "message")

/** The failure of a read, from its cause: the plugin's `RemoteFailed`, or anything else. */
export const readFailureOf = (cause: Cause.Cause<unknown>): ReadFailure => {
  const error = Option.getOrNull(Cause.findErrorOption(cause))
  if (isRemoteFailed(error)) return { reason: error.reason, message: error.message }
  const squashed = Cause.squash(cause)
  const message =
    Predicate.hasProperty(squashed, "message") && typeof squashed.message === "string"
      ? squashed.message
      : String(squashed)
  return { reason: null, message: literal(message) }
}

// ——— The state and the checks ———

/** The tone of the lifecycle badge. */
export const lifecycleToneOf = (state: PullRequest["state"]): "success" | "danger" | "working" =>
  state === "merged" ? "working" : state === "closed" ? "danger" : "success"

/** A check that did not pass: one canceled neither passed nor will by itself. */
export const didNotPass = (check: Pick<Check, "status">): boolean =>
  check.status === "failed" || check.status === "canceled"

/**
 * Whether a check holds the pull request back when it does not pass: a required one does, and any
 * does when none is required.
 */
export const holdsBack = (
  check: Pick<Check, "required">,
  checks: ReadonlyArray<Pick<Check, "required">>,
): boolean => check.required || !checks.some((one) => one.required)

/** How many passed, failed (those that hold it back or not), go on, or say nothing. */
export const checksSummaryOf = (checks: ReadonlyArray<Check>) => {
  const failed = checks.filter(didNotPass)
  const held = failed.filter((one) => holdsBack(one, checks)).length
  return {
    passed: checks.filter((one) => one.status === "success").length,
    failed: held,
    optionalFailed: failed.length - held,
    running: checks.filter((one) => one.status === "running" || one.status === "pending").length,
    skipped: checks.filter((one) => one.status === "skipped" || one.status === "neutral").length,
  }
}

/** The checks by workflow or app, in the order they came (failed first); those of none last. */
export const checksByGroup = (
  checks: ReadonlyArray<Check>,
): ReadonlyArray<{ readonly group: string | null; readonly checks: ReadonlyArray<Check> }> => {
  const groups = new Map<string | null, Array<Check>>()
  for (const check of checks) {
    const group = groups.get(check.group)
    if (group === undefined) groups.set(check.group, [check])
    else group.push(check)
  }
  return [...groups.entries()]
    .sort(([a], [b]) => Number(a === null) - Number(b === null))
    .map(([group, list]) => ({ group, checks: list }))
}

/** How long a check ran, in milliseconds; `null` while it does, or when GitHub does not say. */
export const durationOf = (check: Pick<Check, "startedAt" | "completedAt">): number | null => {
  if (check.startedAt === null || check.completedAt === null) return null
  const ms = Date.parse(check.completedAt) - Date.parse(check.startedAt)
  return Number.isNaN(ms) || ms < 0 ? null : ms
}

// ——— The discussions ———

/** The discussion filters of the overview. */
export const DISCUSSION_FILTERS = ["all", "unresolved", "resolved", "comments"] as const
export type DiscussionFilter = (typeof DISCUSSION_FILTERS)[number]

export interface DiscussionCounts {
  readonly all: number
  readonly unresolved: number
  readonly resolved: number
  /** The comments on their own, and the verdicts of the reviews. */
  readonly comments: number
}

const isOpenThread = (one: Discussion) => one.kind === "thread" && !one.resolved

/** Whether a filter shows a discussion. */
const passes = (one: Discussion, filter: DiscussionFilter): boolean => {
  switch (filter) {
    case "unresolved":
      return isOpenThread(one)
    case "resolved":
      return one.kind === "thread" && one.resolved
    case "comments":
      return one.kind !== "thread"
    default:
      return true
  }
}

/** The discussions a filter shows. */
export const discussionsShown = (
  discussions: ReadonlyArray<Discussion>,
  filter: DiscussionFilter,
): ReadonlyArray<Discussion> => discussions.filter((one) => passes(one, filter))

/** How many discussions each filter holds. */
export const discussionCountsOf = (discussions: ReadonlyArray<Discussion>): DiscussionCounts => ({
  all: discussions.length,
  unresolved: discussionsShown(discussions, "unresolved").length,
  resolved: discussionsShown(discussions, "resolved").length,
  comments: discussionsShown(discussions, "comments").length,
})

/** The filter the overview opens on: the unresolved ones when there are, every one otherwise. */
export const defaultDiscussionFilter = (counts: DiscussionCounts): DiscussionFilter =>
  counts.unresolved > 0 ? "unresolved" : "all"

/** The threads still open, for the threads dialog. */
export const unresolvedThreadsOf = (
  discussions: ReadonlyArray<Discussion>,
): ReadonlyArray<Discussion> => discussions.filter(isOpenThread)

/** A path split for its look: the folder muted, the file strong. */
export const pathParts = (path: string): { readonly dir: string; readonly file: string } => {
  const at = path.lastIndexOf("/")
  return at < 0 ? { dir: "", file: path } : { dir: path.slice(0, at + 1), file: path.slice(at + 1) }
}

// ——— The commits ———

/** The local day of a time, `YYYY-MM-DD`: commits are grouped by it. */
const dayOf = (at: string): string => {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** The commits grouped by the day they were written, newest day first, as GitHub ordered them. */
export const commitsByDay = (
  commits: ReadonlyArray<PullRequestCommit>,
): ReadonlyArray<{ readonly day: string; readonly commits: ReadonlyArray<PullRequestCommit> }> => {
  const groups = new Map<string, Array<PullRequestCommit>>()
  for (const commit of commits) {
    const day = dayOf(commit.authoredAt)
    const group = groups.get(day)
    if (group === undefined) groups.set(day, [commit])
    else group.push(commit)
  }
  return [...groups.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, list]) => ({ day, commits: list }))
}
