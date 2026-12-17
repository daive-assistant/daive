import { Effect, Layer } from "effect"
import { RunNotices } from "../ports/RunNotices.ts"

/**
 * The `RunNotices` that tells nobody: what the runs are given where no notification is wanted (a
 * test of the context alone). The adapter that reaches the person is the app's, which sees the
 * notifications.
 */
export const SilentRunNotices = {
  layer: Layer.succeed(
    RunNotices,
    RunNotices.of({
      notify: Effect.fn("runs.RunNotices.notify")((_notice) => Effect.void),
    }),
  ),
}
