import { Context, type Effect } from "effect"

/**
 * The port through which the body of a run waits for a time (`RunScope.sleepUntil`): the core's one
 * clock, which knows of the machine's sleep. Its adapter is in `app/` (`RunClockLive`); `runs/` may
 * not import `clock/`.
 */
export class RunClock extends Context.Service<
  RunClock,
  {
    /** Waits until `at`: past already, it returns at once. Interruptible, kept nowhere. */
    readonly sleepUntil: (at: number) => Effect.Effect<{ readonly lateMs: number }>
  }
>()("@daive/core/server/runs/RunClock") {}
