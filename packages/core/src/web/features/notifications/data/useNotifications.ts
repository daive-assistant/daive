import type { Notification } from "@daive/sdk/contracts"
import { useHasCatalogs } from "@daive/sdk/i18n/react"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useMemo } from "react"
import { notificationsAtom } from "./notifications.ts"

/**
 * Whether a notice's words are here: the catalogs its title and body are read from are registered.
 * A plugin's catalogs come a moment after the page, while its notices come on a stream of their
 * own: until its words are here, a notice waits (no toast, no row, no card) rather than showing
 * keys no catalog has.
 */
export const useWorded = (): ((notification: Notification) => boolean) => {
  const hasCatalogs = useHasCatalogs()
  return useCallback(
    (notification: Notification) =>
      hasCatalogs(notification.title) &&
      (notification.body === null || hasCatalogs(notification.body)),
    [hasCatalogs],
  )
}

/** The notifications kept whose words are here (`useWorded`), the latest first, followed live. */
export const useNotifications = () => {
  const notifications = useAtomValue(notificationsAtom)
  const worded = useWorded()
  return useMemo(
    () => AsyncResult.map(notifications, (list) => list.filter(worded)),
    [notifications, worded],
  )
}
