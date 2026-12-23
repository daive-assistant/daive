import { VALUE_LIMITS } from "@daive/sdk/contracts"
import type {
  Check,
  CloseReason,
  Discussion,
  DiscussionNote,
  Issue,
  LabelLook,
  Linked,
  Person,
  PullRequest,
  PullRequestChecks,
  PullRequestFacts,
  Reviewer,
  ReviewState,
  Role,
} from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import type {
  Actor,
  AnsweredComment,
  AnsweredIssue,
  AnsweredLink,
  AnsweredPullRequest,
  AnsweredReviewer,
} from "./answers.ts"
import { checkOf, checksOf, summaryOfChecks } from "./checks.ts"
import { linkOfServer, pageUrlOf } from "./links.ts"

/** What GitHub answered, as the plugin's rows hold it. Pure. */

/** A list's nodes, without those GitHub refused. */
const nodesOf = <A>(
  list: { readonly nodes: ReadonlyArray<A | null> | null } | null | undefined,
): ReadonlyArray<A> => (list?.nodes ?? []).filter((node) => node !== null)

/** An app's account, as REST and the site name it: `dependabot[bot]`. */
const loginOf = (actor: Actor): string =>
  actor.__typename === "Bot" && !actor.login.endsWith("[bot]") ? `${actor.login}[bot]` : actor.login

/** An account that is gone: GitHub shows its texts under this name. */
const GHOST: Person = { username: "ghost", name: "ghost", avatarUrl: null }

export const personOf = (actor: Actor | null): Person =>
  actor === null
    ? GHOST
    : {
        username: loginOf(actor),
        name:
          actor.name === undefined || actor.name === null || actor.name === ""
            ? loginOf(actor)
            : actor.name,
        avatarUrl: actor.avatarUrl ?? null,
      }

/** Whether `login` is a machine's: an app's (`…[bot]`), or one the settings name. */
export const isServiceAccount = (login: string, accounts: ReadonlyArray<string>): boolean =>
  login.endsWith("[bot]") || accounts.some((one) => one.toLowerCase() === login.toLowerCase())

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** A label's look: GitHub gives its color without `#`, and leaves the text's to whoever draws it. */
export const labelOf = (label: { readonly name: string; readonly color: string }): LabelLook => {
  const color = /^[0-9a-f]{6}$/i.test(label.color) ? label.color : "ededed"
  const channel = (at: number) => Number.parseInt(color.slice(at, at + 2), 16)
  const light = 0.299 * channel(0) + 0.587 * channel(2) + 0.114 * channel(4) > 150
  return { name: label.name, color: `#${color}`, textColor: light ? "#1f2328" : "#ffffff" }
}

export const linkedOf =
  (origin: string, kind: "pull" | "issues") =>
  (link: AnsweredLink): Linked => {
    const ref = { repository: link.repository.nameWithOwner, number: link.number }
    return {
      id: link.id,
      reference: referenceOf(ref),
      title: link.title,
      url: linkOfServer(link.url, origin) ?? pageUrlOf(origin, kind, ref),
      open: link.state === "OPEN",
    }
  }

/** A description, cut when it is longer than a value may be: the page says so, in its words. */
export const descriptionOf = (text: string): { readonly text: string; readonly cut: boolean } =>
  text.length <= VALUE_LIMITS.text - 100
    ? { text, cut: false }
    : { text: text.slice(0, VALUE_LIMITS.text - 100), cut: true }

/** How much of one comment the page is given. */
const COMMENT_AT_MOST = 20_000

const noteOf = (comment: AnsweredComment, origin: string): DiscussionNote => ({
  id: comment.id,
  databaseId: comment.databaseId,
  author: comment.author === null ? null : personOf(comment.author),
  body: comment.body.slice(0, COMMENT_AT_MOST),
  createdAt: comment.createdAt,
  editedAt: comment.lastEditedAt,
  url: linkOfServer(comment.url, origin),
  cut: comment.body.length > COMMENT_AT_MOST,
})

const verdictOf = (state: string): ReviewState => {
  switch (state) {
    case "APPROVED":
      return "approved"
    case "CHANGES_REQUESTED":
      return "requested_changes"
    case "DISMISSED":
      return "dismissed"
    default:
      return "commented"
  }
}

const teamOf = (reviewer: AnsweredReviewer): string | null =>
  reviewer.slug === undefined ? null : `${reviewer.organization?.login ?? ""}/${reviewer.slug}`

/** Who reviewed or is asked to, each with where they stand: awaited wins over an older verdict. */
const reviewersOf = (raw: AnsweredPullRequest, author: string): ReadonlyArray<Reviewer> => {
  const found = new Map<string, Reviewer>()
  for (const review of [
    ...nodesOf(raw.latestReviews),
    // The latest verdict stands, whatever they commented since.
    ...nodesOf(raw.latestOpinionatedReviews),
  ]) {
    if (review.state === "PENDING") continue
    const person = personOf(review.author)
    if (!same(person.username, author)) {
      found.set(person.username, { ...person, state: verdictOf(review.state), team: false })
    }
  }
  for (const { requestedReviewer: asked } of nodesOf(raw.reviewRequests)) {
    if (asked === null) continue
    const team = teamOf(asked)
    if (team !== null) {
      found.set(team, {
        username: team,
        name: asked.teamName ?? team,
        avatarUrl: null,
        state: "awaited",
        team: true,
      })
    } else if (asked.login !== undefined) {
      const person = personOf({ ...asked, login: asked.login })
      found.set(person.username, { ...person, state: "awaited", team: false })
    }
  }
  return [...found.values()]
}

/** Whether GitHub said whether it merges: it computes it after each push, a moment later. */
export const isSettled = (raw: { readonly mergeable: string; readonly mergeStateStatus: string }) =>
  raw.mergeable !== "UNKNOWN" && raw.mergeStateStatus !== "UNKNOWN"

/** What is said on a pull request, the oldest first. */
const discussionsOf = (raw: AnsweredPullRequest, origin: string): ReadonlyArray<Discussion> => {
  const plain = { resolved: false, resolvedBy: null, position: null, outdated: false } as const
  const threads = nodesOf(raw.reviewThreads).flatMap((thread): ReadonlyArray<Discussion> => {
    // What I have not sent yet (a draft review) is nobody's word.
    const notes = nodesOf(thread.comments).filter((comment) => comment.state !== "PENDING")
    if (notes.length === 0) return []
    return [
      {
        id: thread.id,
        kind: "thread",
        resolved: thread.isResolved,
        resolvedBy: thread.resolvedBy === null ? null : personOf(thread.resolvedBy),
        position: {
          path: thread.path,
          line: thread.line ?? thread.originalLine,
          removed: thread.diffSide === "LEFT",
        },
        outdated: thread.isOutdated,
        verdict: null,
        notes: notes.map((comment) => noteOf(comment, origin)),
        notesCut: (thread.comments?.totalCount ?? 0) > nodesOf(thread.comments).length,
      },
    ]
  })
  const comments = nodesOf(raw.comments).map(
    (comment): Discussion => ({
      id: comment.id,
      kind: "comment",
      ...plain,
      verdict: null,
      notes: [noteOf(comment, origin)],
      notesCut: false,
    }),
  )
  const reviews = nodesOf(raw.reviews).flatMap((review): ReadonlyArray<Discussion> => {
    const verdict = verdictOf(review.state)
    // A comment alone whose text is empty only carries its threads, which are here already.
    if (review.submittedAt === null || (verdict === "commented" && review.body === "")) return []
    return [
      {
        id: review.id,
        kind: "review",
        ...plain,
        verdict,
        notes: [
          noteOf(
            { ...review, databaseId: null, createdAt: review.submittedAt, lastEditedAt: null },
            origin,
          ),
        ],
        notesCut: false,
      },
    ]
  })
  return [...threads, ...comments, ...reviews].sort((a, b) =>
    (a.notes[0]?.createdAt ?? "").localeCompare(b.notes[0]?.createdAt ?? ""),
  )
}

/** A pull request read whole, with what its row keeps beside it. */
export interface PullRequestRead {
  readonly _tag: "PullRequest"
  readonly pullRequest: PullRequest
  readonly description: string
  readonly descriptionCut: boolean
  readonly discussions: ReadonlyArray<Discussion>
  readonly discussionsCut: boolean
  readonly checks: PullRequestChecks
  readonly facts: PullRequestFacts
}

/** Who reads, and what of the settings and of the copy the read depends on. */
export interface ReadAs {
  readonly me: string
  readonly serviceAccounts: ReadonlyArray<string>
  readonly origin: string
}

const stateOf = (state: string): PullRequest["state"] =>
  state === "MERGED" ? "merged" : state === "CLOSED" ? "closed" : "open"

/** How it stands to me: mine first, then what I review, else someone else's. */
const roleOf = (mine: boolean, review: boolean): Role =>
  mine ? "mine" : review ? "review" : "other"

/**
 * A pull request as GitHub answered it. `teamAsksMe`: a search says that a review is asked of me,
 * while only teams are named on it: one of mine. `partial`: the checks, read by REST, when the token
 * does not read them here. `before`: what the copy knew of it, which stands for what GitHub is still
 * computing (`UNKNOWN`).
 */
export const pullRequestRead = (
  raw: AnsweredPullRequest,
  as: ReadAs,
  more: {
    readonly teamAsksMe?: boolean
    readonly partial?: { readonly checks: ReadonlyArray<Check>; readonly total: number } | null
    readonly before?: Pick<PullRequest, "hasConflicts" | "mergeState"> | null
  } = {},
): PullRequestRead => {
  const { me, serviceAccounts, origin } = as
  const author = personOf(raw.author)
  const repository = raw.repository.nameWithOwner
  const ref = { repository, number: raw.number }
  const url = linkOfServer(raw.url, origin) ?? pageUrlOf(origin, "pull", ref)
  const reviewers = reviewersOf(raw, author.username)
  const mine = (login: string) => same(login, me)
  const isPerson = (login: string) => !isServiceAccount(login, serviceAccounts)

  const head = nodesOf(raw.commits)[0]?.commit
  const contexts = head?.statusCheckRollup?.contexts ?? null
  const partial = more.partial ?? null
  const answered = partial?.checks ?? nodesOf(contexts).map(checkOf)
  const summary = summaryOfChecks(answered)

  const discussions = discussionsOf(raw, origin)
  const threads = discussions.filter((one) => one.kind === "thread")
  const byOthers = threads.filter(({ notes: [first] }) => {
    const by = first?.author?.username
    return by !== undefined && !mine(by) && isPerson(by)
  })

  const verdicts = nodesOf(raw.latestOpinionatedReviews).map((review) => ({
    by: personOf(review.author).username,
    state: verdictOf(review.state),
  }))
  const approvedBy = verdicts.filter((one) => one.state === "approved").map((one) => one.by)
  const changesRequestedBy = verdicts
    .filter((one) => one.state === "requested_changes")
    .map((one) => one.by)
  const required = raw.baseRef?.refUpdateRule?.requiredApprovingReviewCount ?? null

  const reviewed = reviewers.filter((one) => one.state !== "awaited" && !one.team)
  const everReviewed = new Set(
    [...nodesOf(raw.latestReviews), ...nodesOf(raw.latestOpinionatedReviews)]
      .filter((review) => review.state !== "PENDING")
      .map((review) => personOf(review.author).username.toLowerCase()),
  )
  const reviewedByMe = everReviewed.has(me.toLowerCase())
  const awaited = reviewers.filter((one) => one.state === "awaited")
  const askedOfMe =
    awaited.some((one) => !one.team && mine(one.username)) ||
    (more.teamAsksMe === true && awaited.some((one) => one.team))
  const assignees = nodesOf(raw.assignees).map(personOf)
  const isMine = mine(author.username) || assignees.some((one) => mine(one.username))

  const settled = isSettled(raw)
  const before = more.before ?? null
  const description = descriptionOf(raw.body)
  const threadsTotal = raw.reviewThreads?.totalCount ?? 0
  return {
    _tag: "PullRequest",
    pullRequest: {
      id: raw.id,
      number: raw.number,
      repository,
      repositoryId: raw.repository.id,
      isPublic: !raw.repository.isPrivate,
      title: raw.title,
      url,
      state: stateOf(raw.state),
      sourceBranch: raw.headRefName,
      targetBranch: raw.baseRefName,
      defaultBranch: raw.repository.defaultBranchRef?.name ?? null,
      headSha: raw.headRefOid,
      headAuthor: head?.author?.user?.login ?? null,
      commits: raw.commits?.totalCount ?? 0,
      fromFork: raw.isCrossRepository,
      author: author.username,
      authorName: author.name,
      labels: nodesOf(raw.labels).map((label) => label.name),
      draft: raw.isDraft,
      hasConflicts:
        raw.mergeable === "UNKNOWN"
          ? (before?.hasConflicts ?? false)
          : raw.mergeable === "CONFLICTING",
      mergeState:
        raw.mergeStateStatus === "UNKNOWN"
          ? (before?.mergeState ?? "UNKNOWN")
          : raw.mergeStateStatus,
      settled,
      ...summary,
      checksUrl: `${url}/checks`,
      approved:
        raw.reviewDecision === null
          ? approvedBy.length > 0 && changesRequestedBy.length === 0
          : raw.reviewDecision === "APPROVED",
      approvedByMe: approvedBy.some(mine),
      approvedBy,
      approvalsLeft:
        raw.reviewDecision === "REVIEW_REQUIRED" ||
        (raw.reviewDecision === "CHANGES_REQUESTED" && required !== null)
          ? Math.max(
              raw.reviewDecision === "REVIEW_REQUIRED" ? 1 : 0,
              (required ?? 1) - approvedBy.length,
            )
          : 0,
      changesRequestedBy,
      reviewers: reviewers.map((one) => one.username),
      askedOfMe,
      reviewedByMe,
      reviewed:
        reviewed.some((one) => isPerson(one.username)) ||
        [...everReviewed].some((login) => !same(login, author.username) && isPerson(login)),
      threads: threads.length,
      unresolvedThreads: threads.filter((one) => !one.resolved).length,
      othersThreads: byOthers.length,
      othersUnresolved: byOthers.filter((one) => !one.resolved).length,
      closes: nodesOf(raw.closingIssuesReferences).map(linkedOf(origin, "issues")),
      role: roleOf(isMine, askedOfMe || reviewedByMe),
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      extras: {
        author,
        reviewers,
        assignees,
        labels: nodesOf(raw.labels).map(labelOf),
        changesCount: raw.changedFiles,
        diffStats: { additions: raw.additions, deletions: raw.deletions },
        commentsCount: raw.comments?.totalCount ?? 0,
      },
    },
    description: description.text,
    descriptionCut: description.cut,
    discussions,
    discussionsCut:
      threadsTotal > nodesOf(raw.reviewThreads).length ||
      (raw.comments?.totalCount ?? 0) > nodesOf(raw.comments).length ||
      (raw.reviews?.totalCount ?? 0) > nodesOf(raw.reviews).length,
    checks: checksOf({
      sha: raw.headRefOid,
      checks: answered,
      total: partial?.total ?? contexts?.totalCount ?? 0,
      partial: partial !== null,
    }),
    facts: {
      mergedBy: raw.mergedBy === null ? null : personOf(raw.mergedBy),
      mergedAt: raw.mergedAt,
      closedAt: raw.closedAt,
      milestone:
        raw.milestone === null
          ? null
          : { title: raw.milestone.title, url: linkOfServer(raw.milestone.url, origin) },
      autoMerge: raw.autoMergeRequest !== null,
      draftReview: (() => {
        const draft = nodesOf(raw.reviews).find(
          (review) => review.state === "PENDING" && mine(personOf(review.author).username),
        )
        return draft === undefined ? null : (linkOfServer(draft.url, origin) ?? url)
      })(),
    },
  }
}

/** An issue read whole; `comments` are its last ones, none when a search gave it. */
export interface IssueRead {
  readonly _tag: "Issue"
  readonly issue: Issue
  readonly description: string
  readonly descriptionCut: boolean
  readonly comments: ReadonlyArray<DiscussionNote>
}

const reasonOf = (raw: AnsweredIssue): CloseReason | null => {
  if (raw.issueState !== "CLOSED") return null
  switch (raw.stateReason) {
    case "COMPLETED":
      return "completed"
    case "NOT_PLANNED":
      return "not_planned"
    case "DUPLICATE":
      return "duplicate"
    default:
      return null
  }
}

export const issueRead = (raw: AnsweredIssue, as: Pick<ReadAs, "me" | "origin">): IssueRead => {
  const { me, origin } = as
  const ref = { repository: raw.repository.nameWithOwner, number: raw.number }
  const assignees = nodesOf(raw.assignees).map(personOf)
  const comments = nodesOf(raw.comments)
  const last = comments.at(-1)
  const description = descriptionOf(raw.body)
  return {
    _tag: "Issue",
    issue: {
      id: raw.id,
      number: raw.number,
      repository: ref.repository,
      repositoryId: raw.repository.id,
      isPublic: !raw.repository.isPrivate,
      title: raw.title,
      url: linkOfServer(raw.url, origin) ?? pageUrlOf(origin, "issues", ref),
      state: raw.issueState === "CLOSED" ? "closed" : "open",
      reason: reasonOf(raw),
      author: personOf(raw.author),
      assignees,
      labels: nodesOf(raw.labels).map(labelOf),
      type: raw.issueType?.name ?? null,
      milestone:
        raw.milestone === null
          ? null
          : { title: raw.milestone.title, url: linkOfServer(raw.milestone.url, origin) },
      parent:
        raw.parent === undefined || raw.parent === null
          ? null
          : linkedOf(origin, "issues")(raw.parent),
      blockedBy: nodesOf(raw.blockedBy).map(linkedOf(origin, "issues")),
      closedBy: nodesOf(raw.closedByPullRequestsReferences).map(linkedOf(origin, "pull")),
      subIssues: {
        total: raw.subIssuesSummary?.total ?? 0,
        completed: raw.subIssuesSummary?.completed ?? 0,
      },
      commentsCount: raw.comments?.totalCount ?? 0,
      lastCommentBy: last === undefined ? null : personOf(last.author).username,
      assignedToMe: assignees.some((one) => same(one.username, me)),
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      closedAt: raw.closedAt,
    },
    description: description.text,
    descriptionCut: description.cut,
    comments: comments.flatMap((comment) =>
      comment.id === undefined || comment.body === undefined || comment.createdAt === undefined
        ? []
        : [
            noteOf(
              {
                id: comment.id,
                databaseId: comment.databaseId ?? null,
                body: comment.body,
                createdAt: comment.createdAt,
                lastEditedAt: comment.lastEditedAt ?? null,
                url: comment.url ?? "",
                author: comment.author,
              },
              origin,
            ),
          ],
    ),
  }
}
