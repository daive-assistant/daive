import { DaiveClient, watchAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"

/** The notifications kept, the latest first, followed live for the whole app. */
export const notificationsAtom = watchAtom(DaiveClient, "WatchNotifications", undefined).pipe(
  Atom.keepAlive,
)

/** How many notifications are unread: the bell's count; 0 until they are read. */
export const unreadCountAtom = Atom.make((get) => {
  const notifications = get(notificationsAtom)
  return AsyncResult.isSuccess(notifications)
    ? notifications.value.filter((notification) => notification.readAt === null).length
    : 0
})

/**
 * Kept alive: the bell, a toast or the palette that calls them may close at once, and a mutation
 * whose last reader leaves is interrupted.
 */
export const markNotificationsReadAtom = DaiveClient.mutation("MarkNotificationsRead").pipe(
  Atom.keepAlive,
)
export const dismissNotificationsAtom = DaiveClient.mutation("DismissNotifications").pipe(
  Atom.keepAlive,
)
