import type { QuotaReading } from "@daive/sdk/contracts"
import { Context, type Effect, type Stream } from "effect"

/**
 * The port through which the queue's gate learns how much of Claude's limits is used: the windows
 * the sessions' `Quota` last read. Its adapter is in `app/` (`ClaudeLimitLive`); `runs/` may not
 * import `sessions/`.
 */
export class ClaudeLimit extends Context.Service<
  ClaudeLimit,
  {
    /**
     * The windows as last read and when, at once and then on every change of the windows; `null`
     * before the first read. Reads nothing itself: a limit nobody read holds nothing.
     */
    readonly reading: Stream.Stream<QuotaReading | null>
    /**
     * Reads the windows when what is known is older than `maxAgeMs`, for a run that starts alone
     * and opens Claude: nobody watches the quota at night. A failed read never fails it, and is
     * not tried again before `maxAgeMs`.
     */
    readonly readIfOlderThan: (maxAgeMs: number) => Effect.Effect<void>
  }
>()("@daive/core/server/runs/ClaudeLimit") {}
