import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Refused } from "../values/Refused.ts"
import { WorktreeRecipe } from "./Recipe.ts"
import { RecipePreview } from "./RecipePreview.ts"
import {
  CheckoutDiff,
  FolderListing,
  RadarPolicy,
  Workspace,
  WorkspaceGit,
  WorkspaceId,
  WorktreePolicy,
} from "./Workspace.ts"

/**
 * The workspaces of this Daive, their git state and their worktrees. Worktrees are created only
 * where a session is placed (one creation path): there is no `CreateWorktree`.
 */
export class WorkspaceRpcs extends RpcGroup.make(
  Rpc.make("WatchWorkspaces", { success: Schema.Array(Workspace), stream: true }),
  /** A folder's sub-folders, for the "Add a workspace" browser; `null`: the home folder. */
  Rpc.make("ListFolders", {
    payload: { path: Schema.NullOr(Schema.String) },
    success: FolderListing,
    error: Refused,
  }),
  /** Adds the folder `path` (realpath; refused when gone, not a folder, or already a workspace). */
  Rpc.make("AddWorkspace", {
    payload: { path: Schema.String, name: Schema.optionalKey(Schema.String) },
    success: Workspace,
    error: Refused,
  }),
  Rpc.make("UpdateWorkspace", {
    payload: {
      id: WorkspaceId,
      name: Schema.optionalKey(Schema.String),
      worktrees: Schema.optionalKey(WorktreePolicy),
      /** Refused with its issues when a field does not fit. */
      recipe: Schema.optionalKey(WorktreeRecipe),
      /** Refused with its issues when beyond `RADAR_LIMITS`. */
      radar: Schema.optionalKey(RadarPolicy),
    },
    success: Workspace,
    error: Refused,
  }),
  /**
   * What a new worktree of the workspace could get, read from its main checkout. Not a `List…`: the
   * probe of the disk writes a file there and deletes it.
   */
  Rpc.make("PreviewWorktreeRecipe", {
    payload: { id: WorkspaceId },
    success: RecipePreview,
    error: Refused,
  }),
  /** Forgets it; nothing on disk is touched. */
  Rpc.make("RemoveWorkspace", { payload: { id: WorkspaceId }, error: Refused }),
  Rpc.make("WatchWorkspaceGit", {
    payload: { id: WorkspaceId },
    success: WorkspaceGit,
    error: Refused,
    stream: true,
  }),
  /**
   * Removes a worktree Daive owns, matched by branch (`null`: detached) AND folder; refused with
   * "nothing is lost" reasons. `force`: any worktree, its changes lost, its branch kept unless Daive
   * created it and its commits live elsewhere; never the workspace's folder nor one a session
   * works in.
   */
  Rpc.make("RemoveWorktree", {
    payload: {
      workspace: WorkspaceId,
      branch: Schema.NullOr(Schema.String),
      path: Schema.String,
      force: Schema.optionalKey(Schema.Boolean),
    },
    error: Refused,
  }),
  /** `git worktree prune`: forgets the worktrees whose folder is gone; how many. */
  Rpc.make("PruneWorktrees", {
    payload: { workspace: WorkspaceId },
    success: Schema.Number,
    error: Refused,
  }),
  /** The session's Changes tab: files and diff of the workspace's folder (`branch: null`) or of one of its worktrees. Bounded; truncation stated. */
  Rpc.make("ListCheckoutDiff", {
    payload: { workspace: WorkspaceId, branch: Schema.NullOr(Schema.String) },
    success: CheckoutDiff,
    error: Refused,
  }),
) {}
