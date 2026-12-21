import { type Issue, issueOf, type Text, WorkspacesMessages } from "@daive/sdk/contracts"

/** What Daive knows of a worktree it is asked to remove: nothing is lost. */
export interface RemovalFacts {
  /** It is the workspace's own folder. */
  readonly main: boolean
  /** Daive created it (its records say so). */
  readonly owned: boolean
  /**
   * Its branch is the one Daive made for it (its records say so): a branch that existed before, or
   * one the session switched to, is never Daive's to delete.
   */
  readonly createdBranch: boolean
  /** Its folder is below the workspace's worktrees root, symlinks resolved. */
  readonly underRoot: boolean
  /** The lock reason; `null`: not locked. */
  readonly locked: string | null
  /** Its folder is gone. */
  readonly prunable: boolean
  /** A session works in it now. */
  readonly busy: boolean
  /** Changed or untracked files; `null`: git could not tell. */
  readonly changed: number | null
  /**
   * Commits on its branch (on its HEAD when detached) that no other branch, remote branch nor tag
   * holds; `null`: git could not tell.
   */
  readonly unique: number | null
  /**
   * The files Daive copied into it (`.env.local`) that changed since: git, which ignores them,
   * would delete them without a word.
   */
  readonly changedCopies: ReadonlyArray<string>
}

/**
 * Why the worktree must stay, most decisive first; none: it can go. Every reason keeps work: Daive
 * removes only a worktree it created, below its root, clean, whose commits live elsewhere, in
 * which no session works, whose copies Daive made are as it left them. `force` (the person asked for it, knowing what is lost) leaves only
 * what is never overridden: the workspace's own folder, a folder already gone, a session at work.
 */
export const removalRefusals = (
  facts: RemovalFacts,
  options: { readonly force?: boolean } = {},
): ReadonlyArray<Text> => {
  if (facts.main) return [WorkspacesMessages.text("removal.main")]
  if (options.force === true) {
    if (facts.prunable) return [WorkspacesMessages.text("removal.gone")]
    return facts.busy ? [WorkspacesMessages.text("removal.busy")] : []
  }
  const reasons: Array<Text> = []
  if (!facts.owned) reasons.push(WorkspacesMessages.text("removal.notOwned"))
  if (!facts.underRoot) reasons.push(WorkspacesMessages.text("removal.outsideRoot"))
  if (facts.prunable) return [...reasons, WorkspacesMessages.text("removal.gone")]
  if (facts.locked !== null) {
    reasons.push(WorkspacesMessages.text("removal.locked", { reason: facts.locked || "-" }))
  }
  if (facts.busy) reasons.push(WorkspacesMessages.text("removal.busy"))
  if (facts.changed === null || facts.unique === null) {
    reasons.push(WorkspacesMessages.text("removal.unreadable"))
  }
  if (facts.changed !== null && facts.changed > 0) {
    reasons.push(WorkspacesMessages.text("removal.changed", { count: facts.changed }))
  }
  if (facts.changedCopies.length > 0) {
    reasons.push(
      WorkspacesMessages.text("removal.copiesChanged", { paths: facts.changedCopies.join(", ") }),
    )
  }
  if (facts.unique !== null && facts.unique > 0) {
    reasons.push(WorkspacesMessages.text("removal.unpushed", { count: facts.unique }))
  }
  return reasons
}

/**
 * Whether the branch goes with the worktree: only the branch Daive made for a worktree it created,
 * whose commits all live elsewhere. A forced removal keeps a branch that holds the only copy of a
 * commit.
 */
export const removesBranch = (facts: RemovalFacts): boolean =>
  facts.owned && facts.createdBranch && facts.unique === 0

/** The refusals as issues of a `Refused`: the web may list them all under the first. */
export const removalIssues = (reasons: ReadonlyArray<Text>): ReadonlyArray<Issue> =>
  reasons.map((reason) => issueOf(reason))
