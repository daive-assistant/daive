import { WorkspaceRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { FolderBrowser } from "../application/FolderBrowser.ts"
import { Workspaces } from "../application/Workspaces.ts"
import { Worktrees } from "../application/Worktrees.ts"

/** `WorkspaceRpcs`: each handler hands over to its service. */
export const WorkspaceHandlers = WorkspaceRpcs.toLayer(
  Effect.gen(function* () {
    const workspaces = yield* Workspaces
    const worktrees = yield* Worktrees
    const folders = yield* FolderBrowser
    return WorkspaceRpcs.of({
      WatchWorkspaces: () => workspaces.changes,
      ListFolders: ({ path }) => folders.list(path),
      AddWorkspace: (input) => workspaces.add(input),
      UpdateWorkspace: ({ id, ...patch }) => workspaces.update(id, patch),
      RemoveWorkspace: ({ id }) => workspaces.remove(id),
      WatchWorkspaceGit: ({ id }) => workspaces.watchGit(id),
      RemoveWorktree: ({ workspace, branch, path, force }) =>
        worktrees.remove(workspace, { path, branch }, force === undefined ? {} : { force }),
      PruneWorktrees: ({ workspace }) => worktrees.prune(workspace),
      ListCheckoutDiff: ({ workspace, branch }) => workspaces.diff(workspace, branch),
    })
  }),
)
