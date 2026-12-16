import type { DataSourceStatus, RemoteFailure, Text } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { Cause, Option, Predicate } from "effect"
import type {
  Discussion,
  LabelLook,
  MergeRequest,
  MergeRequestCommit,
  MergeRequestDetail,
  MergeRequestFacts,
  PipelineJob,
  Reviewer,
} from "../../shared/model.ts"
import { type MergeRequestTab, mergeRequestRouteOf } from "../../shared/reference.ts"

/**
 * What the page of a merge request says: what keeps it from being merged, read-only (Daive never
 * merges); its discussions by filter; its commits by day; its jobs by stage; which read of it is
 * the newest. Pure.
 */

// ——— The route ———

/** The tabs the page shows: "changes" waits for the diff, and opens the overview meanwhile. */
export const DETAIL_TABS = ["overview", "commits", "pipeline"] as const
export type DetailTab = (typeof DETAIL_TABS)[number]

export const detailTabOf = (tab: MergeRequestTab): DetailTab =>
  tab === "changes" ? "overview" : tab

/** The page of a merge request at one of its tabs: `/p/gitlab/mr/<reference>[/<tab>]`. */
export const detailRouteOf = (reference: string, tab: DetailTab): string =>
  `${mergeRequestRouteOf(reference)}${tab === "overview" ? "" : `/${tab}`}`

// ——— The reads ———

/**
 * The newest of two reads of the same merge request: the store's, which follows its data sources,
 * and the one read from GitLab when I asked for it. The later read wins; the store's on a tie.
 */
export const newestDetail = (
  held: MergeRequestDetail | null,
  fresh: MergeRequestDetail | null,
): MergeRequestDetail | null => {
  if (held === null) return fresh
  if (fresh === null) return held
  return fresh.readAt > held.readAt ? fresh : held
}

/**
 * What moves each time a data source of `owner` ends a read: the latest of their reads, `null`
 * before any. The page reads its merge request again from the store when it moves.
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

/** Why a read failed: GitLab's reason when it gave one (`missing`…), and the sentence to show. */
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

// ——— The merge panel ———

/** What keeps a merge request from being merged, in the order a person deals with them. */
export type Blocker =
  | { readonly _tag: "draft" }
  | { readonly _tag: "conflicts" }
  | { readonly _tag: "pipelineFailed" }
  | { readonly _tag: "pipelineRunning" }
  | { readonly _tag: "pipelineMissing" }
  | { readonly _tag: "threads"; readonly count: number }
  | { readonly _tag: "approvals"; readonly left: number }
  | { readonly _tag: "requestedChanges"; readonly names: ReadonlyArray<string> }
  | { readonly _tag: "needsRebase" }
  | { readonly _tag: "blocked" }
  | { readonly _tag: "externalChecks" }
  | { readonly _tag: "commitsStatus" }
  | { readonly _tag: "jira" }
  | { readonly _tag: "other"; readonly status: string }

export type MergePanel =
  | { readonly _tag: "Merged" }
  | { readonly _tag: "Closed" }
  | { readonly _tag: "Ready" }
  | { readonly _tag: "Blocked"; readonly blockers: ReadonlyArray<Blocker> }
  | { readonly _tag: "Unknown" }

/** GitLab still works out whether it can be merged. */
const PENDING = new Set(["checking", "unchecked", "preparing", "approvals_syncing"])

/** `detailed_merge_status` values a field of the merge request already tells. */
const TOLD = new Set([
  "mergeable",
  "draft_status",
  "broken_status",
  "conflict",
  "ci_must_pass",
  "ci_still_running",
  "discussions_not_resolved",
  "not_approved",
  "requested_changes",
  "not_open",
  ...PENDING,
])

/** GitLab's own reasons, each its sentence. */
const STATUS_BLOCKERS: Readonly<Record<string, Blocker>> = {
  need_rebase: { _tag: "needsRebase" },
  blocked_status: { _tag: "blocked" },
  merge_request_blocked: { _tag: "blocked" },
  external_status_checks: { _tag: "externalChecks" },
  status_checks_must_pass: { _tag: "externalChecks" },
  commits_status: { _tag: "commitsStatus" },
  jira_association_missing: { _tag: "jira" },
}

export const blockersOf = (
  mr: MergeRequest,
  facts: Pick<MergeRequestFacts, "approvalsLeft"> | null = null,
): ReadonlyArray<Blocker> => {
  const blockers: Array<Blocker> = []
  const status = mr.mergeStatus
  if (mr.draft) blockers.push({ _tag: "draft" })
  if (mr.hasConflicts || status === "conflict" || status === "broken_status") {
    blockers.push({ _tag: "conflicts" })
  }
  if (mr.pipeline === "failed") blockers.push({ _tag: "pipelineFailed" })
  if (mr.pipeline === "running" || mr.pipeline === "pending") {
    blockers.push({ _tag: "pipelineRunning" })
  }
  if (status === "ci_must_pass" && mr.pipeline === "none") {
    blockers.push({ _tag: "pipelineMissing" })
  }
  if (mr.unresolvedThreads > 0) blockers.push({ _tag: "threads", count: mr.unresolvedThreads })
  if (!mr.approved) {
    const left = facts?.approvalsLeft ?? Math.max(1, mr.approvalsRequired - mr.approvedBy.length)
    blockers.push({ _tag: "approvals", left: Math.max(1, left) })
  }
  const asking = mr.extras.reviewers
    .filter((one) => one.state === "requested_changes")
    .map((one) => one.name)
  if (asking.length > 0) blockers.push({ _tag: "requestedChanges", names: asking })
  const told = STATUS_BLOCKERS[status]
  if (told !== undefined) blockers.push(told)
  else if (!TOLD.has(status) && blockers.length === 0) blockers.push({ _tag: "other", status })
  return blockers
}

export const mergePanelOf = (
  mr: MergeRequest,
  facts: Pick<MergeRequestFacts, "approvalsLeft"> | null = null,
): MergePanel => {
  if (mr.state === "merged") return { _tag: "Merged" }
  if (mr.state === "closed") return { _tag: "Closed" }
  const blockers = blockersOf(mr, facts)
  if (blockers.length > 0) return { _tag: "Blocked", blockers }
  if (mr.mergeStatus === "mergeable") return { _tag: "Ready" }
  if (PENDING.has(mr.mergeStatus)) return { _tag: "Unknown" }
  return { _tag: "Blocked", blockers: [{ _tag: "other", status: mr.mergeStatus }] }
}

// ——— The header ———

/** The tone of the lifecycle badge. */
export const lifecycleToneOf = (state: MergeRequest["state"]): "success" | "danger" | "working" =>
  state === "merged" ? "working" : state === "closed" ? "danger" : "success"

/** GitLab's title without its draft prefix: the "Draft" pill says it. */
export const withoutDraftPrefix = (title: string): string =>
  title.replace(/^\s*(\[draft\]|\(draft\)|draft:|draft\s+-|wip:|\[wip\])\s*/i, "")

/** Up to `max` labels, and the rest, which a "+N" names. */
export const labelsShown = (
  labels: ReadonlyArray<LabelLook>,
  max: number,
): { readonly shown: ReadonlyArray<LabelLook>; readonly rest: ReadonlyArray<LabelLook> } => ({
  shown: labels.slice(0, max),
  rest: labels.slice(max),
})

const REVIEW_ORDER: Readonly<Record<Reviewer["state"], number>> = {
  requested_changes: 0,
  unreviewed: 1,
  review_started: 1,
  reviewed: 1,
  unapproved: 1,
  approved: 2,
}

/** The reviewers in the order a person reads them: who holds it back first, who approved last. */
export const reviewersInOrder = (reviewers: ReadonlyArray<Reviewer>): ReadonlyArray<Reviewer> =>
  [...reviewers].sort((a, b) => REVIEW_ORDER[a.state] - REVIEW_ORDER[b.state])

// ——— The discussions ———

/** The discussion filters of the overview. */
export const DISCUSSION_FILTERS = ["all", "unresolved", "resolved", "comments"] as const
export type DiscussionFilter = (typeof DISCUSSION_FILTERS)[number]

export interface DiscussionCounts {
  readonly all: number
  readonly unresolved: number
  readonly resolved: number
  readonly comments: number
  readonly activity: number
}

/** How many discussions each filter holds; GitLab's own activity apart. */
export const discussionCountsOf = (discussions: ReadonlyArray<Discussion>): DiscussionCounts => {
  const written = discussions.filter((one) => one.kind !== "activity")
  return {
    all: written.length,
    unresolved: written.filter((one) => one.kind === "thread" && !one.resolved).length,
    resolved: written.filter((one) => one.kind === "thread" && one.resolved).length,
    comments: written.filter((one) => one.kind === "comment").length,
    activity: discussions.length - written.length,
  }
}

/** The discussions a filter shows, GitLab's activity among them when asked. */
export const discussionsShown = (
  discussions: ReadonlyArray<Discussion>,
  filter: DiscussionFilter,
  activity: boolean,
): ReadonlyArray<Discussion> =>
  discussions.filter((one) => {
    if (one.kind === "activity") return activity && filter === "all"
    switch (filter) {
      case "unresolved":
        return one.kind === "thread" && !one.resolved
      case "resolved":
        return one.kind === "thread" && one.resolved
      case "comments":
        return one.kind === "comment"
      default:
        return true
    }
  })

/** The filter the overview opens on: the unresolved ones when there are, every one otherwise. */
export const defaultDiscussionFilter = (counts: DiscussionCounts): DiscussionFilter =>
  counts.unresolved > 0 ? "unresolved" : "all"

/** The threads still open, for the threads dialog. */
export const unresolvedThreadsOf = (
  discussions: ReadonlyArray<Discussion>,
): ReadonlyArray<Discussion> => discussions.filter((one) => one.kind === "thread" && !one.resolved)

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

/** The commits grouped by the day they were written, newest day first, as GitLab ordered them. */
export const commitsByDay = (
  commits: ReadonlyArray<MergeRequestCommit>,
): ReadonlyArray<{ readonly day: string; readonly commits: ReadonlyArray<MergeRequestCommit> }> => {
  const groups = new Map<string, Array<MergeRequestCommit>>()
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

// ——— The jobs ———

/** What a job's status counts as, for a stage and the summary. */
export type JobState = "success" | "failed" | "allowedFailure" | "running" | "skipped" | "other"

export const jobStateOf = (job: PipelineJob): JobState => {
  switch (job.status) {
    case "success":
      return "success"
    case "failed":
      return job.allowFailure ? "allowedFailure" : "failed"
    case "running":
    case "pending":
    case "created":
    case "preparing":
    case "waiting_for_resource":
      return "running"
    case "skipped":
    case "canceled":
      return "skipped"
    default:
      return "other"
  }
}

export interface StageColumn {
  readonly name: string
  /** The worst of its jobs: a failed job makes the stage failed. */
  readonly state: JobState
  readonly jobs: ReadonlyArray<PipelineJob>
}

const WORST: ReadonlyArray<JobState> = [
  "failed",
  "running",
  "allowedFailure",
  "other",
  "skipped",
  "success",
]

/**
 * The jobs by stage, in GitLab's order of the stages: GitLab creates a pipeline's jobs stage by
 * stage, so a stage's lowest job id says where it stands (`build` before `test`), whatever order
 * the jobs were listed in. Within a stage, the jobs as listed.
 */
export const jobsByStage = (jobs: ReadonlyArray<PipelineJob>): ReadonlyArray<StageColumn> => {
  const stages = new Map<string, Array<PipelineJob>>()
  for (const job of jobs) {
    const list = stages.get(job.stage)
    if (list === undefined) stages.set(job.stage, [job])
    else list.push(job)
  }
  const first = (list: ReadonlyArray<PipelineJob>) => Math.min(...list.map((job) => job.id))
  return [...stages.entries()]
    .sort(([, a], [, b]) => first(a) - first(b))
    .map(([name, list]) => {
      const states = new Set(list.map(jobStateOf))
      return {
        name,
        state: WORST.find((state) => states.has(state)) ?? "other",
        jobs: list,
      }
    })
}

/** How many jobs succeeded, failed, were skipped: the pipeline card's summary. */
export const jobSummaryOf = (
  jobs: ReadonlyArray<PipelineJob>,
): Readonly<Record<JobState, number>> => {
  const summary: Record<JobState, number> = {
    success: 0,
    failed: 0,
    allowedFailure: 0,
    running: 0,
    skipped: 0,
    other: 0,
  }
  for (const job of jobs) summary[jobStateOf(job)] += 1
  return summary
}

/** The failed jobs, those that block first. */
export const failedJobsOf = (jobs: ReadonlyArray<PipelineJob>): ReadonlyArray<PipelineJob> =>
  jobs
    .filter((job) => job.status === "failed")
    .sort((a, b) => Number(a.allowFailure) - Number(b.allowFailure))
