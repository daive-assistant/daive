/**
 * The work context: the tree of the work under way (runs, sessions, their tasks, my commands), a
 * projection never kept, which every surface reads (`WatchWork`), and the one Stop of any of its
 * nodes (`StopWork`). It reads the sessions and the runs; nothing reads it but its RPCs.
 */
import { Work } from "./application/Work.ts"

export { Work } from "./application/Work.ts"
export {
  EMPTY_TREE,
  type TasksOf,
  underRoot,
  type WorkSources,
  type WorkTree,
  workOf,
} from "./domain/workTree.ts"
export { WorkHandlers } from "./rpc/handlers.ts"

/** Every service of the context. Needs the sessions (`HeldSessions`, `SessionTasks`, `SessionCommands`) and the runs (`RunStore`, `Launcher`). */
export const WorkLive = Work.layer
