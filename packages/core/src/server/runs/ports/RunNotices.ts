import type { NewNotification } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/**
 * The port through which runs tell the person what happened to one of them (`noticeOf`: it waits
 * for me, it is done, it failed, it was interrupted), one notice per run, naming its action and
 * its targets by reference. Its adapter is in `app/`, which sees the notifications and sends each
 * as the core's; `SilentRunNotices` tells nobody.
 */
export class RunNotices extends Context.Service<
  RunNotices,
  {
    /** Tells the person `notice`. Never fails: a notice refused never stops a run. */
    readonly notify: (notice: NewNotification) => Effect.Effect<void>
  }
>()("@daive/core/server/runs/RunNotices") {}
