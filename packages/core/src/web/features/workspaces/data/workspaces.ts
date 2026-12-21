import type { WorkspaceGit } from "@daive/sdk/contracts"
import { DaiveClient, watchAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"

/**
 * The workspaces of this Daive, with what git says of them now: the SDK's, one subscription for the
 * whole app and its plugins (the list, the sidebar, the pages).
 */
export { workspacesAtom } from "@daive/sdk/web"

/** The main checkout's status and the worktrees of the workspace `id`, read every 5 s by the server. */
export const workspaceGitAtom = Atom.family((id: string) =>
  watchAtom(DaiveClient, "WatchWorkspaceGit", { id }),
)

/** What a session outside any workspace has of git: nothing, ever. */
export const noWorkspaceGitAtom: Atom.Atom<AsyncResult.AsyncResult<WorkspaceGit, never>> =
  Atom.make(AsyncResult.initial())

export const listFoldersAtom = DaiveClient.mutation("ListFolders")
export const addWorkspaceAtom = DaiveClient.mutation("AddWorkspace")
export const updateWorkspaceAtom = DaiveClient.mutation("UpdateWorkspace")
/**
 * What a new worktree of the workspace `id` could get, read from its main checkout when the page
 * opens (and again on "Try again").
 */
export const recipePreviewAtom = Atom.family((id: string) =>
  DaiveClient.query("PreviewWorktreeRecipe", { id }),
)
export const removeWorkspaceAtom = DaiveClient.mutation("RemoveWorkspace")
export const removeWorktreeAtom = DaiveClient.mutation("RemoveWorktree")
export const pruneWorktreesAtom = DaiveClient.mutation("PruneWorktrees")

/** The changes of a workspace's own folder (`branch: null`) or of its worktree on `branch`. */
export const checkoutDiffAtom = Atom.family((key: string) => {
  const [workspace = "", branch = ""] = key.split("\0")
  return DaiveClient.query("ListCheckoutDiff", {
    workspace,
    branch: branch === "" ? null : branch,
  })
})

/** The key of `checkoutDiffAtom`. */
export const checkoutKey = (workspace: string, branch: string | null) =>
  `${workspace}\0${branch ?? ""}`

/**
 * The changed files of several checkouts at once (keys of `checkoutDiffAtom`, one per line), for
 * the conflict radar: each with its result, read in parallel.
 */
export const checkoutsFilesAtom = Atom.family((keys: string) =>
  Atom.make((get) =>
    keys
      .split("\n")
      .filter((key) => key !== "")
      .map((key) => ({ key, result: get(checkoutDiffAtom(key)) })),
  ),
)
