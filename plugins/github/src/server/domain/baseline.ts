import type { EventName, IssueEventName } from "../../shared/events.ts"
import type { ChecksStatus, PullRequest, Role } from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import type { Reply } from "./activity.ts"
import { isServiceAccount } from "./read.ts"
import type { IssueRow } from "./rows.ts"
import { stageOf } from "./stages.ts"

/**
 * What tells a change of a pull request or an issue: references and states only, never a title or a
 * description. The store gives a row before and after a read (`KindChanges`); their states, set
 * side by side here, give the events and the notices. Pure.
 */

/** Who pushed last: me, a machine, someone else; `null` when GitHub does not know them. */
type Pusher = "me" | "service" | "other" | null

export interface BaselineItem {
  readonly reference: string
  readonly role: Role
  readonly toReview: boolean
  /** GitHub said it can be merged; never while it computes it. */
  readonly ready: boolean
  readonly checks: ChecksStatus
  readonly failedChecks: number
  /** Those that count are over. */
  readonly checksOver: boolean
  readonly checksAt: string | null
  readonly hasConflicts: boolean
  readonly approved: boolean
  readonly changesRequestedBy: ReadonlyArray<string>
  /** Threads someone else started, neither me nor a service account. */
  readonly threads: number
  readonly sha: string
  readonly pusher: Pusher
  readonly commits: number
  readonly updatedAt: string
}

const pusherOf = (pr: PullRequest, me: string, accounts: ReadonlyArray<string>): Pusher =>
  pr.headAuthor === null
    ? null
    : pr.headAuthor.toLowerCase() === me.toLowerCase()
      ? "me"
      : isServiceAccount(pr.headAuthor, accounts)
        ? "service"
        : "other"

/** The states of a pull request, as `me` reads it. */
export const baselineItemOf = (
  pr: PullRequest,
  me: string,
  serviceAccounts: ReadonlyArray<string>,
): BaselineItem => {
  const stage = stageOf(pr)
  return {
    reference: referenceOf(pr),
    role: pr.role,
    toReview: stage === "toReview",
    ready: stage === "ready" && pr.settled,
    checks: pr.checks,
    failedChecks: pr.failedChecks.length,
    checksOver: pr.checks !== "none" && pr.awaitedChecks.length === 0,
    checksAt: pr.checksAt,
    hasConflicts: pr.hasConflicts,
    approved: pr.approved,
    changesRequestedBy: pr.changesRequestedBy,
    threads: pr.othersThreads,
    sha: pr.headSha,
    pusher: pusherOf(pr, me, serviceAccounts),
    commits: pr.commits,
    updatedAt: pr.updatedAt,
  }
}

/** The states of several pull requests, by id. */
export type Baseline = Readonly<Record<string, BaselineItem>>

/** What happened to which pull request or issue, states only. */
export interface Change<Name extends string = EventName> {
  readonly id: string
  readonly reference: string
  readonly name: Name
  readonly state: Readonly<Record<string, string | number | boolean>>
  /**
   * What names this occurrence when the change itself knows it (the newest reply, the commits
   * pushed), whichever instance tells it.
   */
  readonly occurrence?: string
}
export type IssueChange = Change<IssueEventName>

/** What became of a row that left: read from it, or asked of GitHub. */
export type Departure = "merged" | "closed" | "open" | "unknown"

/** A commit's short form, as GitHub shows it. */
export const shortSha = (sha: string): string => sha.slice(0, 7)

/**
 * What changed from `before` to `after`, for the pull requests in both or in `after` alone,
 * then those of `before` that left, by what became of them (`departures`).
 *
 * By role: mine tell their checks, conflicts, threads, reviews and that they are ready; those I
 * review that a review is asked of me; both that their checks are over, a reply (`replies`, by id;
 * on those I review, in a thread I opened or wrote in), a push someone else made, and a departure.
 * Someone else's, which only a search of mine brings, tells nothing.
 */
export const changesBetween = (
  before: Baseline,
  after: Baseline,
  departures: Readonly<Record<string, Departure>>,
  replies: Readonly<Record<string, ReadonlyArray<Reply>>> = {},
): ReadonlyArray<Change> => {
  const changes: Array<Change> = []
  const add = (
    id: string,
    item: BaselineItem,
    name: EventName,
    state: Change["state"] = {},
    occurrence?: string,
  ) =>
    changes.push({
      id,
      reference: item.reference,
      name,
      state,
      ...(occurrence === undefined ? {} : { occurrence }),
    })

  /** One notice per pull request for its replies, however many threads got some. */
  const replied = (id: string, now: BaselineItem, mineOnly: boolean) => {
    const found = (replies[id] ?? []).filter((one) => !mineOnly || one.mine)
    const [first] = found
    if (first === undefined) return
    add(
      id,
      now,
      "threadReplied",
      {
        thread: first.discussion,
        threads: found.length,
        count: found.reduce((sum, one) => sum + one.count, 0),
      },
      found
        .map((one) => one.last)
        .toSorted()
        .at(-1) ?? "",
    )
  }

  const pushed = (
    id: string,
    was: BaselineItem,
    now: BaselineItem,
    tells: (pusher: Pusher) => boolean,
  ) => {
    if (was.sha === now.sha || !tells(now.pusher)) return
    const more = now.commits - was.commits
    add(
      id,
      now,
      "commitsPushed",
      { from: shortSha(was.sha), to: shortSha(now.sha), ...(more > 0 ? { commits: more } : {}) },
      `${was.sha}..${now.sha}`,
    )
  }

  for (const [id, now] of Object.entries(after)) {
    const was = before[id]
    const run = (item: BaselineItem) => `${item.sha}:${item.checksAt}:${item.checks}`
    if (
      was !== undefined &&
      now.role !== "other" &&
      now.checksOver &&
      (now.checks === "success" || now.checks === "failed") &&
      (!was.checksOver || run(now) !== run(was))
    ) {
      add(id, now, "checksFinished", { checks: now.checks }, run(now))
    }
    if (now.role === "review") {
      if (now.toReview && !(was?.role === "review" && was.toReview)) add(id, now, "toReview")
      if (was?.role !== "review") continue
      replied(id, now, true)
      // The author pushed: I may look again. Not when GitHub says it was me or a machine.
      pushed(id, was, now, (pusher) => pusher === null || pusher === "other")
      continue
    }
    if (was === undefined || now.role !== "mine" || was.role !== "mine") continue
    if (now.checks === "failed" && (was.checks !== "failed" || now.sha !== was.sha)) {
      add(id, now, "checksFailed", { failed: now.failedChecks })
    }
    if (now.checks === "success" && was.checks === "failed") add(id, now, "checksPassed")
    // GitHub computes again whether it merges each time the target branch moves: ready again with
    // nothing new on it is not news.
    if (now.ready && !was.ready) add(id, now, "ready", {}, `${now.sha}:${now.updatedAt}`)
    if (now.hasConflicts && !was.hasConflicts) add(id, now, "conflicts")
    if (now.threads > was.threads) add(id, now, "newThreads", { count: now.threads - was.threads })
    if (now.approved && !was.approved) add(id, now, "approved")
    if (now.changesRequestedBy.some((one) => !was.changesRequestedBy.includes(one))) {
      add(id, now, "changesRequested")
    }
    replied(id, now, false)
    // Mine: only a push GitHub says someone else made; mine are no news.
    pushed(id, was, now, (pusher) => pusher === "other")
  }

  for (const [id, was] of Object.entries(before)) {
    if (Object.hasOwn(after, id) || was.role === "other") continue
    const departure = departures[id]
    if (departure === "merged" || departure === "closed") add(id, was, departure)
  }
  return changes
}

/** Whether what happens to an issue is news to me: assigned to me, or written by me. */
export const isMyIssue = ({ issue, me }: IssueRow): boolean =>
  issue.assignedToMe || issue.author.username.toLowerCase() === me.toLowerCase()

/** What an issue is made of, but for its comments and its state. */
const contentOf = ({ issue, description }: IssueRow): string =>
  JSON.stringify([
    issue.title,
    description,
    issue.type,
    issue.milestone?.title ?? null,
    issue.labels.map((label) => label.name).toSorted(),
    issue.assignees.map((one) => one.username).toSorted(),
  ])

/**
 * What changed on an issue from `was` (`null`: the copy did not hold it) to `now` (`null`: it left,
 * and `departure` says what became of it).
 */
export const issueChanges = (input: {
  readonly id: string
  readonly was: IssueRow | null
  readonly now: IssueRow | null
  readonly departure?: Departure
  readonly serviceAccounts: ReadonlyArray<string>
}): ReadonlyArray<IssueChange> => {
  const { id, was, now } = input
  const found: Array<IssueChange> = []
  const row = now ?? was
  if (row === null) return found
  const add = (name: IssueEventName, state: Change["state"] = {}, occurrence?: string) =>
    found.push({
      id,
      reference: referenceOf(row.issue),
      name,
      state,
      ...(occurrence === undefined ? {} : { occurrence }),
    })
  if (now === null) {
    if (
      was !== null &&
      isMyIssue(was) &&
      was.issue.state === "open" &&
      input.departure === "closed"
    ) {
      add("closed")
    }
    return found
  }
  if (now.issue.assignedToMe && was?.issue.assignedToMe !== true) add("assigned")
  if (was === null || !isMyIssue(now)) return found
  if (was.issue.state === "open" && now.issue.state === "closed") add("closed")
  if (was.issue.state === "closed" && now.issue.state === "open") add("reopened")
  const by = now.issue.lastCommentBy
  const more = now.issue.commentsCount - was.issue.commentsCount
  if (
    more > 0 &&
    by !== null &&
    by.toLowerCase() !== now.me.toLowerCase() &&
    !isServiceAccount(by, input.serviceAccounts)
  ) {
    add("commented", { count: more }, `comments:${now.issue.commentsCount}`)
  }
  if (contentOf(was) !== contentOf(now)) add("changed")
  return found
}
