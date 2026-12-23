import { Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import {
  CloseReason,
  CustomFilter,
  CustomView,
  Found,
  GitHubFailed,
  GitHubState,
  IssueDetail,
  IssuesState,
  PullRequestCommits,
  PullRequestDetail,
  PullRequestItem,
} from "./model.ts"

export * from "./events.ts"
export * from "./filter.ts"
export * from "./model.ts"
export * from "./ready.ts"
export * from "./reference.ts"

/** An issue or a pull request, by its repository's full name and its number there. */
const byReference = { repository: Schema.String, number: Schema.Number }

/**
 * The RPCs of the GitHub plugin, served on its own socket (`pluginRpcPath`). `List…` only read: the
 * web sends them again after a lost connection. Two write on GitHub, each on my own gesture, on an
 * issue, and only while the setting `allowWrites` is on: `SetIssueState` and `AddIssueComment`.
 */
export class GitHubRpcs extends RpcGroup.make(
  /**
   * The synced pull requests, the views that filter them, my views and filters, and whether
   * GitHub is set up: on every change.
   */
  Rpc.make("WatchPullRequestViews", { success: GitHubState, stream: true }),
  /**
   * A pull request by its reference: as Daive holds it, else read now from GitHub, and then kept
   * up to date while its page is read. `fresh`: read now from GitHub whatever Daive holds (the
   * page's Refresh). One whose checks run is read now too.
   *
   * Named `List…` though it does more than read: once the pull request was read, one the sync
   * does not hold is followed (an instance of the source `opened`, 50 at most, the least recently
   * read closed first).
   */
  Rpc.make("ListPullRequest", {
    payload: { ...byReference, fresh: Schema.optionalKey(Schema.Boolean) },
    success: PullRequestDetail,
    error: GitHubFailed,
  }),
  /** The commits of a pull request, newest first, read once per change of it. */
  Rpc.make("ListPullRequestCommits", {
    payload: byReference,
    success: PullRequestCommits,
    error: GitHubFailed,
  }),
  /**
   * Makes a view (`id` null) or changes one: its name and its filter as text. Refused when the
   * name is empty, the filter does not read, the view is gone or there are too many.
   */
  Rpc.make("SavePullRequestView", {
    payload: { id: Schema.NullOr(Schema.String), name: Schema.String, filter: Schema.String },
    success: CustomView,
    error: Refused,
  }),
  /** Removes a view I made; its id is not given again. */
  Rpc.make("DeletePullRequestView", {
    payload: { id: Schema.String },
    error: Refused,
  }),
  /**
   * Makes a filter (`id` null) or changes one: its name and its conditions as text, a view's.
   * Refused as a view is.
   */
  Rpc.make("SavePullRequestFilter", {
    payload: { id: Schema.NullOr(Schema.String), name: Schema.String, filter: Schema.String },
    success: CustomFilter,
    error: Refused,
  }),
  /** Removes a filter I made; its id is not given again. */
  Rpc.make("DeletePullRequestFilter", {
    payload: { id: Schema.String },
    error: Refused,
  }),
  /**
   * The open pull requests Daive holds that match `query` (reference, title, source branch,
   * author), the latest activity first: for the palette.
   */
  Rpc.make("ListPullRequestMatches", {
    payload: { query: Schema.String },
    success: Schema.Array(PullRequestItem),
  }),
  /** Whether a reference is a pull request or an issue: they share their numbers. */
  Rpc.make("ListReference", {
    payload: byReference,
    success: Found,
    error: GitHubFailed,
  }),
  /** The copied issues, and whether GitHub is set up: on every change. */
  Rpc.make("WatchIssues", { success: IssuesState, stream: true }),
  /** An issue and its last comments, followed as a pull request is (`ListPullRequest`). */
  Rpc.make("ListIssue", {
    payload: { ...byReference, fresh: Schema.optionalKey(Schema.Boolean) },
    success: IssueDetail,
    error: GitHubFailed,
  }),
  /**
   * Closes an issue (with a reason) or opens it again. Refused for a pull request, which GitHub
   * would close the same way: the issue is read again by its id just before.
   */
  Rpc.make("SetIssueState", {
    payload: { id: Schema.String, to: Schema.Union([Schema.Literal("open"), CloseReason]) },
    success: IssueDetail,
    error: Refused,
  }),
  /** Posts a comment I typed on an issue, as I typed it. */
  Rpc.make("AddIssueComment", {
    payload: { id: Schema.String, text: Schema.String },
    success: IssueDetail,
    error: Refused,
  }),
) {}
