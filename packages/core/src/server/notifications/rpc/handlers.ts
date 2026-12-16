import { NotificationRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { NoticeKinds } from "../application/NoticeKinds.ts"
import { NotificationCenter } from "../application/NotificationCenter.ts"

/** `NotificationRpcs`: each handler hands over to its service. */
export const NotificationHandlers = NotificationRpcs.toLayer(
  Effect.gen(function* () {
    const notifications = yield* NotificationCenter
    const kinds = yield* NoticeKinds
    return NotificationRpcs.of({
      WatchNotifications: () => notifications.changes,
      MarkNotificationsRead: ({ ids, href }) => notifications.markRead(ids, href),
      DismissNotifications: ({ ids }) => notifications.dismiss(ids),
      WatchNoticeKinds: () => kinds.changes,
    })
  }),
)
