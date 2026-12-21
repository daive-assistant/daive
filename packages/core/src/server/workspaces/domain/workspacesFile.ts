import {
  Prepared,
  RadarPolicy,
  WorkspaceId,
  WorktreePolicy,
  WorktreeRecipe,
} from "@daive/sdk/contracts"
import { Schema } from "effect"

/** A worktree Daive created, so that it is the only kind ever offered for removal. */
export const OwnedWorktree = Schema.Struct({
  /** Its folder, as created (resolved). */
  path: Schema.String,
  branch: Schema.String,
  /** Daive made `branch` for it (absent: it did not, the branch existed before). */
  createdBranch: Schema.optionalKey(Schema.Boolean),
  /** Daive made `branch` from the default branch: what is in it is mine (absent: it did not). */
  fromDefault: Schema.optionalKey(Schema.Boolean),
  /** Epoch milliseconds. */
  at: Schema.Number,
  /** What Daive did to it (absent: made before Daive prepared any). */
  prepared: Schema.optionalKey(Prepared),
})
export type OwnedWorktree = typeof OwnedWorktree.Type

/** What Daive keeps of a workspace: never what git says, which is read again. */
export const WorkspaceRecord = Schema.Struct({
  id: WorkspaceId,
  name: Schema.String,
  /** Realpath at add time. */
  path: Schema.String,
  /** What it was when added: a repository stays one (`available` turns false if it no longer is). */
  kind: Schema.Literals(["git", "folder"]),
  addedAt: Schema.Number,
  worktrees: WorktreePolicy,
  /** What a new worktree gets (absent: the defaults). */
  recipe: Schema.optionalKey(WorktreeRecipe),
  /** What the collision radar watches of it (absent: all, the defaults ignored). */
  radar: Schema.optionalKey(RadarPolicy),
  owned: Schema.Array(OwnedWorktree),
})
export type WorkspaceRecord = typeof WorkspaceRecord.Type

/** `workspaces.json` v1: references and paths only. */
export const WorkspacesFile = Schema.Struct({
  version: Schema.Literal(1),
  workspaces: Schema.Array(WorkspaceRecord),
})
export type WorkspacesFile = typeof WorkspacesFile.Type

export const WORKSPACES_FILE = "workspaces.json"

export const WORKSPACES_FILE_SPEC = {
  schema: WorkspacesFile,
  version: 1,
  empty: { version: 1, workspaces: [] },
} as const

/** The longest name of a workspace. */
export const NAME_AT_MOST = 80

/** Strips the credentials of URLs in a git message (`https://user:token@host`), which may show. */
export const withoutCredentials = (text: string): string =>
  text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, "$1")

/** The first meaningful line of what git said, without credentials, for a refusal. */
export const gitReasonOf = (stderr: string): string => {
  const lines = withoutCredentials(stderr)
    .split("\n")
    .map((line) => line.replace(/^(fatal|error|warning):\s*/i, "").trim())
    .filter((line) => line !== "" && !line.startsWith("hint:"))
  return (lines[0] ?? "").slice(0, 300)
}
