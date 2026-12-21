import { Schema } from "effect"
import { Text } from "../values/Text.ts"
import { RecipeName } from "./Recipe.ts"
import { WorkspaceId } from "./Workspace.ts"

/** At most this many groups are read of a checkout. */
export const PREVIEW_GROUPS_AT_MOST = 50

/**
 * What a new worktree of a workspace could get, read from its main checkout: what git ignores there,
 * by name. The page decides what is taken (`takes`) and counts what a new worktree gets as I switch.
 */
export const RecipePreview = Schema.Struct({
  workspace: WorkspaceId,
  /** Taken ones first, then by count; at most `PREVIEW_GROUPS_AT_MOST`. */
  groups: Schema.Array(
    Schema.Struct({
      name: RecipeName,
      files: Schema.Int,
      folders: Schema.Int,
      /** Up to 3 paths, relative to the checkout. */
      examples: Schema.Array(Schema.String),
    }),
  ),
  /** Groups beyond those listed. */
  more: Schema.Int,
  /** More than 5,000 ignored entries: only the first were read. */
  truncated: Schema.Boolean,
  /** `null`: folders can be cloned there; else why not. */
  noClone: Schema.NullOr(Text),
  /** The lockfile of the checkout's root, and whether it is the one of the default branch. */
  lockfile: Schema.NullOr(Schema.Struct({ file: Schema.String, same: Schema.Boolean })),
  /** From the lockfile; never run unless I save it. */
  suggestedSetup: Schema.NullOr(Schema.String),
  /** The last worktree Daive made here that was ready: how long it took, and when. */
  last: Schema.NullOr(Schema.Struct({ readyInMs: Schema.Number, at: Schema.Number })),
  readAt: Schema.Number,
})
export type RecipePreview = typeof RecipePreview.Type
