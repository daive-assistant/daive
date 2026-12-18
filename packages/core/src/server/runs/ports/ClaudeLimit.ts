import type { QuotaWindow } from "@daive/sdk/contracts"
import { Context, type Stream } from "effect"

/**
 * The port through which the queue's gate learns how much of Claude's limits is used: the windows
 * the sessions' `Quota` last read. Its adapter is in `app/` (`ClaudeLimitLive`); `runs/` may not
 * import `sessions/`.
 */
export class ClaudeLimit extends Context.Service<
  ClaudeLimit,
  {
    /**
     * The windows as last read, at once and then on every change; `null` before the first read.
     * Reads nothing itself: a limit nobody read holds nothing.
     */
    readonly windows: Stream.Stream<ReadonlyArray<QuotaWindow> | null>
  }
>()("@daive/core/server/runs/ClaudeLimit") {}
