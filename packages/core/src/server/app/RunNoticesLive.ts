import { CORE_SOURCE } from "@daive/sdk/contracts"
import { Effect, Layer } from "effect"
import { NotificationCenter } from "../notifications/index.ts"
import { RunNotices } from "../runs/index.ts"

/**
 * The `RunNotices` that reaches the person: each notice of a run is a notification of the core
 * (`run.waiting`, `run.succeeded`, `run.failed`, `run.interrupted`), one per run, its latest state
 * in place of the one before. The app wires it: runs know nothing of notifications. A kind the
 * person muted is not shown, as for any notification.
 */
export const RunNoticesLive = Layer.effect(
  RunNotices,
  Effect.gen(function* () {
    const center = yield* NotificationCenter
    return RunNotices.of({
      notify: Effect.fn("app.RunNotices.notify")(function* (notice) {
        yield* center.notify(CORE_SOURCE, notice).pipe(
          // A notice refused never stops a run: the refusal is logged.
          Effect.catchTag("Refused", (refused) =>
            Effect.logWarning("A run notice was refused", refused.message),
          ),
        )
      }),
    })
  }),
)
