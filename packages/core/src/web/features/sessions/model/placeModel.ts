/**
 * The folder shown for a worktree: from the workspace's folder when it is inside it
 * (`.claude/worktrees/rounding`), else whole.
 */
export const shownPath = (path: string, workspacePath: string | null): string =>
  workspacePath !== null && path.startsWith(`${workspacePath}/`)
    ? path.slice(workspacePath.length + 1)
    : path
