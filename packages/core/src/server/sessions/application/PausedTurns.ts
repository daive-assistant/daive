import type { Refused } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/**
 * The turns paused for want of quota, as I pilot them: what `SessionsService` provides beside
 * `Sessions`, for the one RPC that is mine alone (a plugin never sends a paused turn early).
 */
export class PausedTurns extends Context.Service<
  PausedTurns,
  {
    /**
     * "Try now": sends the paused turn of the session `id` before its time. Claude refusing it
     * again leaves it paused; a turn that is not paused is refused `core.sessions.notPaused`,
     * and no place for its process `core.sessions.tooManyProcesses`.
     */
    readonly retry: (id: string) => Effect.Effect<void, Refused>
  }
>()("@daive/core/server/sessions/PausedTurns") {}
