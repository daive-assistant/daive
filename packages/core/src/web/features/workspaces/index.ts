/**
 * Workspaces, git and worktrees: their pages and Settings tabs (`routes.ts`), their sidebar entry
 * (`nav.ts`), and what other features use of them: the workspaces followed live, the Add workspace
 * dialog (the sidebar's "+" and the palette's "Add a workspace" open `/workspaces?add=1`), the
 * close-session worktree choice (the session page) and the changes of a checkout (the session's
 * Changes tab).
 */
export { AddWorkspaceDialog } from "./components/AddWorkspaceDialog.tsx"
export {
  type ChangedFile,
  ChangesPanes,
  CheckoutChanges,
} from "./components/CheckoutChanges.tsx"
export {
  CloseSessionWorktree,
  useRemoveSessionWorktree,
  useSessionWorktree,
  type WorktreeChoice,
} from "./components/CloseSessionWorktree.tsx"
export { WorkspaceIcon } from "./components/WorkspaceIcon.tsx"
export { noWorkspaceGitAtom, workspaceGitAtom, workspacesAtom } from "./data/workspaces.ts"
export { WorkspacesWebMessages } from "./messages.ts"
export { sessionCountsOf, workspaceOfPath, worktreeRouteOf } from "./model/workspacesModel.ts"
