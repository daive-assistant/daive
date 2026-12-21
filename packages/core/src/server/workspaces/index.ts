/**
 * The workspaces context: workspaces, their git state, their worktrees and the folder browser.
 */
import { Layer } from "effect"
import { FolderBrowser } from "./application/FolderBrowser.ts"
import { GitReads } from "./application/GitReads.ts"
import { GitSnapshots } from "./application/GitSnapshots.ts"
import { WorkspaceRecords } from "./application/WorkspaceRecords.ts"
import { Workspaces } from "./application/Workspaces.ts"
import { WorktreePreparation } from "./application/WorktreePreparation.ts"
import { Worktrees } from "./application/Worktrees.ts"

export { NodeCloner } from "./adapters/NodeCloner.ts"
export { NodeGit } from "./adapters/NodeGit.ts"
export { NodePortProbe } from "./adapters/NodePortProbe.ts"
export { FolderBrowser } from "./application/FolderBrowser.ts"
export { type DiffOptions, type FolderFacts, GitReads } from "./application/GitReads.ts"
export { GitSnapshots, SNAPSHOTS_FOLDER } from "./application/GitSnapshots.ts"
export { type PlacedCheckout, type WorkspacePatch, Workspaces } from "./application/Workspaces.ts"
export {
  BY_ME,
  type PlaceContext,
  type WorktreeGiven,
  WorktreePreparation,
} from "./application/WorktreePreparation.ts"
export {
  type IsolatedInput,
  type RemovalOptions,
  type RemovalTarget,
  Worktrees,
} from "./application/Worktrees.ts"
export { WORKSPACES_FILE } from "./domain/workspacesFile.ts"
export type { PortSlice, WorktreeTold } from "./domain/worktreePorts.ts"
export { BusyCheckouts } from "./ports/BusyCheckouts.ts"
export { CloneFailed, Cloner } from "./ports/Cloner.ts"
export {
  GitFailed,
  type GitObjects,
  type GitOptions,
  type GitOutput,
  GitRunner,
} from "./ports/GitRunner.ts"
export { PortProbe } from "./ports/PortProbe.ts"
export { WorkspaceHandlers } from "./rpc/handlers.ts"

/**
 * Every service of the context. Needs the `GitRunner`, `Cloner`, `PortProbe` and `BusyCheckouts` ports, `Home`, `AppInfo`,
 * `ShellCommands` (a worktree's setup), `ChildEnv` (the person's home folder), `Confinement` and the platform's file system.
 */
export const WorkspacesLive = Layer.mergeAll(Workspaces.layer, FolderBrowser.layer).pipe(
  Layer.provideMerge(Layer.merge(Worktrees.layer, WorktreePreparation.layer)),
  Layer.provideMerge(Layer.merge(GitReads.layer, GitSnapshots.layer)),
  Layer.provideMerge(WorkspaceRecords.layer),
)
