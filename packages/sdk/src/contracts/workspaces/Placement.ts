import { Schema } from "effect"
import { Text } from "../values/Text.ts"
import { WorkspaceId } from "./Workspace.ts"

/**
 * Which checkout of a workspace a run works in, once planned.
 * - `Main`: the workspace's own folder.
 * - `Existing`: a worktree that is a target itself (launched on a worktree).
 * - `Isolated`: a new worktree named `name` on `branch`, from `base` (`null`: the default branch).
 *   Reused when a worktree of that branch exists.
 * - `Branch`: the remote branch `branch` checked out in a worktree: fetched, refused when it
 *   diverged, reusing a worktree that has it, keeping unpushed local commits.
 */
export const Checkout = Schema.TaggedUnion({
  Main: {},
  Existing: { branch: Schema.String, path: Schema.String },
  Isolated: { name: Schema.String, branch: Schema.String, base: Schema.NullOr(Schema.String) },
  Branch: { branch: Schema.String },
})
export type Checkout = typeof Checkout.Type

export const Placement = Schema.Struct({ workspace: WorkspaceId, checkout: Checkout })
export type Placement = typeof Placement.Type

/** A placement with its folder: predicted by the planner, made real (and replaced) by the core in `preparing`. */
export const PlannedPlacement = Schema.Struct({
  workspace: WorkspaceId,
  checkout: Checkout,
  path: Schema.String,
})
export type PlannedPlacement = typeof PlannedPlacement.Type

/**
 * Where a target says it should run: computed on the server by its kind (`workspaceFor`), shipped in
 * its snapshot. Plugin concepts (a remote of a forge, a label of a tracker) stay in the plugin.
 * - `Found`: that workspace; `checkout` when the target is a checkout itself (a worktree).
 * - `Pick`: the person chooses among `options`; `linked` are offered first.
 * - `Nowhere`: no workspace can hold it, and why.
 */
export const WorkspaceChoice = Schema.TaggedUnion({
  Found: { workspace: WorkspaceId, checkout: Schema.optionalKey(Checkout) },
  Pick: { options: Schema.Array(WorkspaceId), linked: Schema.Array(WorkspaceId) },
  Nowhere: { reason: Text },
})
export type WorkspaceChoice = typeof WorkspaceChoice.Type
