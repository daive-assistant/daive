import { Context, type Effect } from "effect"
import type { NewNotification, Notification, Refused } from "../contracts/index.ts"
import type { EventRef, NoticeRef } from "../plugin/index.ts"
import type { RowId } from "./Store.ts"

/** What a plugin tells, its kind given by what it is about (`Notifications.notify`). */
export interface NoticeEntry extends Omit<NewNotification, "kind" | "entity"> {
  /** The row it is about, when it tells an event of a kind of the plugin's store. */
  readonly id?: RowId | undefined
}

/**
 * What Daive tells the person. A plugin's notifications are sent under its own id, each of a
 * kind it declared (an event's notice, or one of its `notices`); one of a kind the person muted is
 * neither kept nor shown.
 */
export class Notifications extends Context.Service<
  Notifications,
  {
    /**
     * Tells `about`: an event of the handle that declares its notice
     * (`Plugin.events.merge_request.ready`), the row `id` then what it is about, or one of its
     * notices told apart (`Plugin.notices.message`). Refused when the event declares no notice,
     * or when it is not the plugin's own.
     */
    readonly notify: (
      // biome-ignore lint/suspicious/noExplicitAny: any event's data
      about: EventRef<any> | NoticeRef,
      notification: NoticeEntry,
    ) => Effect.Effect<Notification, Refused>
  }
>()("@daive/sdk/server/Notifications") {}
