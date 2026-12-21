import {
  branchFor,
  type Effort,
  PARK_AFTER_MINUTES,
  type PermissionMode,
  type Preferences,
  type WorktreePolicy,
  worktreeFolderOf,
} from "@daive/sdk/contracts"

/** The choice that leaves the model to Claude Code (`Preferences.sessions.model` is `null`). */
export const CLAUDE_CODE_MODEL = "default"

/**
 * What the model of a new session can be set to: Claude Code's own, each alias the session
 * header offers, and the model saved if it is none of them (an id set by hand earlier), so that
 * choosing nothing never loses it.
 */
export const modelChoices = (
  saved: string | null,
  aliases: ReadonlyArray<string>,
): ReadonlyArray<string> => [
  CLAUDE_CODE_MODEL,
  ...aliases,
  ...(saved === null || aliases.includes(saved) ? [] : [saved]),
]

/** The choice that shows the model `saved`. */
export const modelChoiceOf = (saved: string | null): string => saved ?? CLAUDE_CODE_MODEL

/** The choice that leaves the effort to Claude Code (`Preferences.sessions.effort` is `null`). */
export const CLAUDE_CODE_EFFORT = "default"

/** The choice that shows the effort `saved`. */
export const effortChoiceOf = (saved: Effort | null): Effort | typeof CLAUDE_CODE_EFFORT =>
  saved ?? CLAUDE_CODE_EFFORT

/** The whole number typed in a field, or `null` when it is not one between `bounds`. */
export const wholeOf = (
  typed: string,
  bounds: { readonly min: number; readonly max: number },
): number | null => {
  const trimmed = typed.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  return value >= bounds.min && value <= bounds.max ? value : null
}

/**
 * The park delay typed in the field, in whole minutes, or `null` when it is not one the settings
 * take (`PARK_AFTER_MINUTES`).
 */
export const parkMinutesOf = (typed: string): number | null => wholeOf(typed, PARK_AFTER_MINUTES)

/**
 * The `SetPreferences` patch for a new default: the server replaces each top-level key, so
 * `sessions` goes whole.
 */
export const sessionsPatch = (
  preferences: Preferences,
  change: {
    readonly permissionMode?: PermissionMode
    readonly model?: string
    readonly effort?: Effort | typeof CLAUDE_CODE_EFFORT
    readonly parkAfterMinutes?: number
    readonly checks?: Preferences["sessions"]["checks"]
  },
): { readonly sessions: Preferences["sessions"] } => ({
  sessions: {
    ...preferences.sessions,
    ...(change.permissionMode === undefined ? {} : { permissionMode: change.permissionMode }),
    ...(change.model === undefined
      ? {}
      : { model: change.model === CLAUDE_CODE_MODEL ? null : change.model }),
    ...(change.effort === undefined
      ? {}
      : { effort: change.effort === CLAUDE_CODE_EFFORT ? null : change.effort }),
    ...(change.parkAfterMinutes === undefined ? {} : { parkAfterMinutes: change.parkAfterMinutes }),
    ...(change.checks === undefined ? {} : { checks: change.checks }),
  },
})

/** The name a session is given in the preview of the worktree policy. */
export const SAMPLE_NAME = "Fix the login"

/**
 * The policy a new workspace takes, as typed: each part trimmed, or `null` while one is empty (a
 * workspace needs a folder and a branch template).
 */
export const worktreePolicyOf = (typed: WorktreePolicy): WorktreePolicy | null => {
  const root = typed.root.trim()
  const branch = typed.branch.trim()
  return root === "" || branch === "" ? null : { root, branch }
}

/**
 * What a session named `SAMPLE_NAME` gets under `policy`: its branch, and its folder under the
 * worktrees folder, relative to the workspace's folder unless the policy's is absolute.
 */
export const worktreePreviewOf = (
  policy: WorktreePolicy,
): { readonly branch: string; readonly folder: string } => {
  const root = policy.root.replace(/^\.\/+/, "").replace(/\/+$/, "")
  return {
    branch: branchFor(policy, SAMPLE_NAME),
    folder: `${root}/${worktreeFolderOf(SAMPLE_NAME)}`,
  }
}
