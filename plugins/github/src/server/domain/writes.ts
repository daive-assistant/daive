import type { GraphQLRequest } from "@daive/sdk/server"
import type { CloseReason } from "../../shared/model.ts"
import type { Reference } from "../../shared/reference.ts"
import { repositoryPath } from "./links.ts"
import { RESOLVE_THREAD } from "./queries.ts"

/**
 * Every write Daive may send to GitHub, as the closed list of its requests: the route of each
 * (method and path under its repository) and the fields of its body, nothing else. Nothing that
 * merges, creates, or closes a pull request: a body names only the fields of its own write, so no
 * field of the pull request a write does not own can ride along. For GitHub a pull request is an
 * issue: `issueState` would close one, which is why what calls it reads the issue again first. Pure.
 */

/** The routes of the writes, under `/repos/:owner/:repo`. The one list: a new write is added here. */
export const WRITE_ROUTES = {
  review: { method: "POST", path: "/pulls/:number/reviews" },
  comment: { method: "POST", path: "/issues/:number/comments" },
  reply: { method: "POST", path: "/pulls/:number/comments/:comment/replies" },
  labels: { method: "POST", path: "/issues/:number/labels" },
  unlabel: { method: "DELETE", path: "/issues/:number/labels/:label" },
  reviewers: { method: "POST", path: "/pulls/:number/requested_reviewers" },
  assignees: { method: "POST", path: "/issues/:number/assignees" },
  pullDescription: { method: "PATCH", path: "/pulls/:number" },
  issueDescription: { method: "PATCH", path: "/issues/:number" },
  rerun: { method: "POST", path: "/actions/runs/:run/rerun-failed-jobs" },
  issueState: { method: "PATCH", path: "/issues/:number" },
} as const

export type WriteRoute = keyof typeof WRITE_ROUTES

/** A comment of a review on a line of the diff, as the pull request leaves the file. */
export interface LineComment {
  readonly path: string
  readonly line: number
  readonly body: string
}

/** What a review says; `null`: it is kept as my draft, which I submit myself on GitHub. */
export type ReviewEvent = "COMMENT" | "REQUEST_CHANGES" | "APPROVE" | null

/** A write, by what it does. Its text is inert already (`inert.ts`), unless I typed it myself. */
export type GitHubWrite =
  /** A review of the commit `sha`, all its comments at once. */
  | {
      readonly _tag: "Review"
      readonly event: ReviewEvent
      readonly sha: string
      readonly body: string
      readonly comments: ReadonlyArray<LineComment>
    }
  /** A comment on the pull request or the issue. */
  | { readonly _tag: "Comment"; readonly body: string }
  /** A reply in a thread, which its first comment names. */
  | { readonly _tag: "Reply"; readonly comment: number; readonly body: string }
  | { readonly _tag: "Resolve"; readonly thread: string }
  | { readonly _tag: "AddLabels"; readonly labels: ReadonlyArray<string> }
  | { readonly _tag: "RemoveLabel"; readonly label: string }
  | {
      readonly _tag: "AddReviewers"
      readonly people: ReadonlyArray<string>
      /** Teams of the repository's owner, by their slug. */
      readonly teams: ReadonlyArray<string>
    }
  | { readonly _tag: "AddAssignees"; readonly assignees: ReadonlyArray<string> }
  | {
      readonly _tag: "SetDescription"
      readonly of: "pull_request" | "issue"
      readonly description: string
    }
  /** Runs the failed jobs of a run of GitHub Actions again. */
  | { readonly _tag: "RerunFailed"; readonly run: number }
  /** Closes the issue, with why, or opens it again: on my own gesture alone. */
  | { readonly _tag: "SetIssueState"; readonly to: "open" | CloseReason }

/** A request of a write: REST, or the one mutation. */
export type WriteRequest =
  | {
      readonly _tag: "Rest"
      readonly route: WriteRoute
      readonly method: (typeof WRITE_ROUTES)[WriteRoute]["method"]
      readonly path: string
      readonly body: Readonly<Record<string, unknown>>
    }
  | { readonly _tag: "GraphQL"; readonly request: GraphQLRequest }

/** The request of `what` on the pull request or the issue `ref`. */
export const requestOf = (ref: Reference, what: GitHubWrite): WriteRequest => {
  const on = (
    route: WriteRoute,
    body: Readonly<Record<string, unknown>>,
    values: Readonly<Record<string, string | number>> = {},
  ): WriteRequest => {
    const all: Readonly<Record<string, string | number>> = { number: ref.number, ...values }
    // Each `:name` is one segment.
    const path = WRITE_ROUTES[route].path.replace(/:([a-z]+)/g, (_, name: string) =>
      encodeURIComponent(String(all[name] ?? "")),
    )
    return {
      _tag: "Rest",
      route,
      method: WRITE_ROUTES[route].method,
      path: `${repositoryPath(ref.repository)}${path}`,
      body,
    }
  }
  switch (what._tag) {
    case "Review":
      return on("review", {
        commit_id: what.sha,
        ...(what.event === null ? {} : { event: what.event }),
        ...(what.body === "" ? {} : { body: what.body }),
        comments: what.comments.map(({ path, line, body }) => ({
          path,
          line,
          side: "RIGHT",
          body,
        })),
      })
    case "Comment":
      return on("comment", { body: what.body })
    case "Reply":
      return on("reply", { body: what.body }, { comment: what.comment })
    case "Resolve":
      return {
        _tag: "GraphQL",
        request: {
          operation: "ResolveReviewThread",
          query: RESOLVE_THREAD,
          variables: { threadId: what.thread },
        },
      }
    case "AddLabels":
      return on("labels", { labels: [...what.labels] })
    case "RemoveLabel":
      return on("unlabel", {}, { label: what.label })
    case "AddReviewers":
      return on("reviewers", { reviewers: [...what.people], team_reviewers: [...what.teams] })
    case "AddAssignees":
      return on("assignees", { assignees: [...what.assignees] })
    case "SetDescription":
      return on(what.of === "issue" ? "issueDescription" : "pullDescription", {
        body: what.description,
      })
    case "RerunFailed":
      return on("rerun", {}, { run: what.run })
    case "SetIssueState":
      return on(
        "issueState",
        what.to === "open"
          ? { state: "open", state_reason: "reopened" }
          : { state: "closed", state_reason: what.to },
      )
  }
}
