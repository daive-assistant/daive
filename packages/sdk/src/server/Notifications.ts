import { Context, type Effect } from "effect"
import type { NewNotification, Notification, Refused } from "../contracts/index.ts"

/**
 * What Daive tells the person. A plugin's notifications are sent under its own id, each of a
 * kind it declared in `notices`; one of a kind the person muted is neither kept nor shown.
 */
export class Notifications extends Context.Service<
  Notifications,
  {
    /** Refused when the plugin did not declare the kind. */
    readonly notify: (notification: NewNotification) => Effect.Effect<Notification, Refused>
  }
>()("@daive/sdk/server/Notifications") {}
