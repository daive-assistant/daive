import { Context, type Effect } from "effect"

/**
 * Whether a session works in a folder now, so that a worktree in use is never removed.
 * Its adapter lives in `app/` and reads `Sessions`: workspaces does not
 * depend on sessions.
 */
export class BusyCheckouts extends Context.Service<
  BusyCheckouts,
  {
    readonly busy: (path: string) => Effect.Effect<boolean>
  }
>()("@daive/core/server/workspaces/BusyCheckouts") {}
