import { Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import {
  CustomFilter,
  CustomView,
  GitLabFailed,
  GitLabState,
  MergeRequestCommits,
  MergeRequestDetail,
  MergeRequestItem,
  MergeRequestPipeline,
} from "./model.ts"

export * from "./events.ts"
export * from "./filter.ts"
export * from "./model.ts"
export * from "./reference.ts"

/**
 * The RPCs of the GitLab plugin, served on its own socket (`pluginRpcPath`). GitLab is only
 * read: nothing here writes to it. `List…` only read: the web sends them again after a lost
 * connection.
 */
export class GitLabRpcs extends RpcGroup.make(
  /**
   * The synced merge requests, the views that filter them, my views and filters, and whether
   * GitLab is set up: on every change.
   */
  Rpc.make("WatchMergeRequestViews", { success: GitLabState, stream: true }),
  /**
   * A merge request by its reference (`team/api!42`): as Daive holds it, else read now from
   * GitLab, and then kept up to date while its page is read. `fresh`: read now from GitLab
   * whatever Daive holds (the page's Refresh).
   *
   * Named `List…` though it does more than read: once the merge request was read, one the sync
   * does not hold is followed (an instance of the source `opened`, 50 at most, the least recently
   * read closed first). Renaming it is wider than this call.
   */
  Rpc.make("ListMergeRequest", {
    payload: {
      project: Schema.String,
      iid: Schema.Number,
      fresh: Schema.optionalKey(Schema.Boolean),
    },
    success: MergeRequestDetail,
    error: GitLabFailed,
  }),
  /** The head pipeline of a merge request and its jobs; read now while the pipeline runs. */
  Rpc.make("ListMergeRequestPipeline", {
    payload: { project: Schema.String, iid: Schema.Number },
    success: MergeRequestPipeline,
    error: GitLabFailed,
  }),
  /** The commits of a merge request, newest first, read once per change of it. */
  Rpc.make("ListMergeRequestCommits", {
    payload: { project: Schema.String, iid: Schema.Number },
    success: MergeRequestCommits,
    error: GitLabFailed,
  }),
  /**
   * Makes a view (`id` null) or changes one: its name and its filter as text. Refused when the
   * name is empty, the filter does not read, the view is gone or there are too many.
   */
  Rpc.make("SaveMergeRequestView", {
    payload: { id: Schema.NullOr(Schema.String), name: Schema.String, filter: Schema.String },
    success: CustomView,
    error: Refused,
  }),
  /** Removes a view I made; its id is not given again. */
  Rpc.make("DeleteMergeRequestView", {
    payload: { id: Schema.String },
    error: Refused,
  }),
  /**
   * Makes a filter (`id` null) or changes one: its name and its conditions as text, a view's.
   * Refused as a view is.
   */
  Rpc.make("SaveMergeRequestFilter", {
    payload: { id: Schema.NullOr(Schema.String), name: Schema.String, filter: Schema.String },
    success: CustomFilter,
    error: Refused,
  }),
  /** Removes a filter I made; its id is not given again. */
  Rpc.make("DeleteMergeRequestFilter", {
    payload: { id: Schema.String },
    error: Refused,
  }),
  /**
   * The open merge requests Daive holds that match `query` (reference, title, source branch,
   * author), the latest activity first: for the palette.
   */
  Rpc.make("ListMergeRequestMatches", {
    payload: { query: Schema.String },
    success: Schema.Array(MergeRequestItem),
  }),
) {}
