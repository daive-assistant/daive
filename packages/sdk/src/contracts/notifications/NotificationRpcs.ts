import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { NoticeKindInfo, Notification } from "./Notification.ts"

export class NotificationRpcs extends RpcGroup.make(
  /** The notifications kept, the latest first, at once and then on every change. */
  Rpc.make("WatchNotifications", {
    success: Schema.Array(Notification),
    stream: true,
  }),
  /**
   * Marks the notifications `ids` as read, or every one without `ids`. With `href` (a route of the
   * app, the page the person looks at), only those about it: read on view, matched on the server.
   */
  Rpc.make("MarkNotificationsRead", {
    payload: {
      ids: Schema.optionalKey(Schema.Array(Schema.String)),
      href: Schema.optionalKey(Schema.String),
    },
  }),
  /** Forgets the notifications `ids`, or every one without `ids`. */
  Rpc.make("DismissNotifications", {
    payload: { ids: Schema.optionalKey(Schema.Array(Schema.String)) },
  }),
  /** Every declared notice kind of the core and of the plugins, for Settings › Notifications. */
  Rpc.make("WatchNoticeKinds", { success: Schema.Array(NoticeKindInfo), stream: true }),
) {}
