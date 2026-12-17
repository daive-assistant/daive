import type { NewNotification } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/**
 * The port through which the triggers tell the person that an automation waits for their go-ahead
 * (`automation.waiting`, one notice per rule), and that it no longer does. Its adapter is in
 * `app/`, which sees the notifications and sends each as the core's; `SilentAutomationNotices`
 * tells nobody.
 */
export class AutomationNotices extends Context.Service<
  AutomationNotices,
  {
    /** Tells the person `notice`. Never fails: a notice refused never stops the engine. */
    readonly notify: (notice: NewNotification) => Effect.Effect<void>
    /** Nothing waits any more under the notice `key`: what said it waits is read. */
    readonly ended: (key: string) => Effect.Effect<void>
  }
>()("@daive/core/server/triggers/AutomationNotices") {}
