import { TargetsMessages } from "./messages.ts"
import type { FieldInfo } from "./Target.ts"

/**
 * The core's own kinds of target, registered through the same `Catalog` API as the plugins'. They
 * are not rows of a store: the core publishes them from its workspaces.
 */
export const WORKSPACE_KIND = "workspace"
export const WORKTREE_KIND = "worktree"

/** The id of the worktree target on `branch` of `workspace`: `<workspace>:<branch>`. Also its label. */
export const worktreeId = (workspace: string, branch: string): string => `${workspace}:${branch}`

const own = (field: Omit<FieldInfo, "trust" | "lazy" | "builtin">): FieldInfo => ({
  ...field,
  trust: "own",
  lazy: false,
  builtin: false,
})

/**
 * The fields of a `workspace` target, after the built-in ones. Its `name` is its id, its `branch`
 * `null` (`hasBranch: false`). The `{ from: "workspace" }` source reads the same names.
 */
export const WORKSPACE_FIELDS: ReadonlyArray<FieldInfo> = [
  own({
    name: "id",
    type: "string",
    label: TargetsMessages.text("field.id"),
    description: "The workspace's id, a slug such as api.",
  }),
  own({
    name: "path",
    type: "path",
    label: TargetsMessages.text("field.path"),
    description: "The absolute path of the workspace's folder.",
  }),
  own({
    name: "remote",
    type: "url",
    label: TargetsMessages.text("field.remote"),
    description: "The URL of its git remote origin, or null.",
  }),
  own({
    name: "default_branch",
    type: "branch",
    label: TargetsMessages.text("field.defaultBranch"),
    description: "Its default branch, or null.",
  }),
  own({
    name: "kind",
    type: { choice: ["git", "folder"] },
    label: TargetsMessages.text("field.kind"),
    description: "git for a repository, folder for a plain folder.",
  }),
]

/**
 * The fields of a `worktree` target, after the built-in ones. Only worktrees with a branch that are
 * not prunable are targets. Its `name` and `branch` are its branch (`hasBranch: true`).
 */
export const WORKTREE_FIELDS: ReadonlyArray<FieldInfo> = [
  own({
    name: "workspace",
    type: "string",
    label: TargetsMessages.text("field.workspace"),
    description: "The id of the workspace it belongs to.",
  }),
  own({
    name: "path",
    type: "path",
    label: TargetsMessages.text("field.path"),
    description: "The absolute path of the worktree's folder.",
  }),
  own({
    name: "default_branch",
    type: "branch",
    label: TargetsMessages.text("field.defaultBranch"),
    description: "The default branch of its workspace, or null.",
  }),
  own({
    name: "ahead",
    type: "number",
    label: TargetsMessages.text("field.ahead"),
    description: "Commits ahead of the default branch, or null when git could not tell.",
  }),
  own({
    name: "behind",
    type: "number",
    label: TargetsMessages.text("field.behind"),
    description: "Commits behind the default branch, or null when git could not tell.",
  }),
  own({
    name: "dirty",
    type: "number",
    label: TargetsMessages.text("field.dirty"),
    description: "Number of changed files, or null when its status could not be read.",
  }),
  own({
    name: "owned",
    type: "boolean",
    label: TargetsMessages.text("field.owned"),
    description: "Whether Daive created it (only those are ever offered for removal).",
  }),
]
