import { CORE_SOURCE } from "@daive/sdk/contracts"
import { Effect, Layer } from "effect"
import { NotificationCenter } from "../notifications/index.ts"
import { AutomationNotices } from "../triggers/index.ts"

/**
 * The `AutomationNotices` that reaches the person: an automation I let start alone that no longer
 * does is a notification of the core (`automation.changed`), one per rule, read once it does again
 * or asks me first; a scheduled one that failed alone 3 times in a row and asks first again is
 * another (`automation.fellBack`), sent once, read once I let it start alone again. What waits for
 * my go-ahead is a run, told by the runs (`run.waiting`).
 * The app wires it: the triggers know nothing of notifications.
 */
export const AutomationNoticesLive = Layer.effect(
  AutomationNotices,
  Effect.gen(function* () {
    const center = yield* NotificationCenter
    return AutomationNotices.of({
      notify: Effect.fn("app.AutomationNotices.notify")(function* (notice) {
        yield* center.notify(CORE_SOURCE, notice).pipe(
          // A notice refused never stops the engine: the refusal is logged.
          Effect.catchTag("Refused", (refused) =>
            Effect.logWarning("An automation notice was refused", refused.message),
          ),
        )
      }),
      ended: Effect.fn("app.AutomationNotices.ended")(function* (key, kind) {
        yield* center.conditionEnded({ source: CORE_SOURCE, key, kind })
      }),
    })
  }),
)
