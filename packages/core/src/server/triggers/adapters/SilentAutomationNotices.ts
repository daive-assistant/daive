import { Effect, Layer } from "effect"
import { AutomationNotices } from "../ports/AutomationNotices.ts"

/**
 * The `AutomationNotices` that tells nobody: what the triggers are given where no notification is
 * wanted (a test of the context alone). The adapter that reaches the person is the app's, which
 * sees the notifications.
 */
export const SilentAutomationNotices = {
  layer: Layer.succeed(
    AutomationNotices,
    AutomationNotices.of({
      notify: Effect.fn("triggers.AutomationNotices.notify")((_notice) => Effect.void),
      ended: Effect.fn("triggers.AutomationNotices.ended")((_key, _kind) => Effect.void),
    }),
  ),
}
