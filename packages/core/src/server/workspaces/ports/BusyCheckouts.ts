import { Context, type Effect } from "effect"

/**
 * Whether a session works in a folder now, or is held there at all, so that a worktree in use is
 * never removed. Its adapter lives in `app/` and reads `Sessions`: workspaces does not depend on
 * sessions.
 */
export class BusyCheckouts extends Context.Service<
  BusyCheckouts,
  {
    /**
     * A session works in `path` now (under way, or its process open), or a run under way is placed
     * there, but the run `exceptRun` (the one being placed there, which is not in its own way).
     */
    readonly busy: (path: string, exceptRun?: string | null) => Effect.Effect<boolean>
    /**
     * A session Daive holds, in any state, has `path` for its folder or its worktree, but the
     * session `except` (the one being closed): its next message would find the folder gone.
     */
    readonly held: (path: string, except: string | null) => Effect.Effect<boolean>
  }
>()("@daive/core/server/workspaces/BusyCheckouts") {}
