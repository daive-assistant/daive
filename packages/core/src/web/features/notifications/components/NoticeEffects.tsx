import { CORE_SOURCE } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { dismissToast, toast } from "@daive/sdk/ui"
import { glancingAtom, hrefOf, showingAtom, usePath, useSlots } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react"
import { deskItemsAtom, deskOverlayAtom, noticeHasLine, thingLookupAtom } from "../../desk/index.ts"
import { shownSessionsAtom } from "../../sessions/index.ts"
import { preferencesAtom } from "../../settings/index.ts"
import { markNotificationsReadAtom, notificationsAtom } from "../data/notifications.ts"
import { useWorded } from "../data/useNotifications.ts"
import { NotificationsWebMessages } from "../messages.ts"
import {
  browserNotices,
  isGlanced,
  noticePlan,
  placesShown,
  readOnView,
  TONE_OF_LEVEL,
} from "../model/notices.ts"
import { NoticeCard } from "./NoticeCard.tsx"

const useVisible = () =>
  useSyncExternalStore(
    (onChange) => {
      document.addEventListener("visibilitychange", onChange)
      return () => document.removeEventListener("visibilitychange", onChange)
    },
    () => document.visibilityState === "visible",
    () => true,
  )

/** Whether this browser shows notifications of its own for Daive now. */
const browserGranted = (): boolean =>
  typeof Notification !== "undefined" && Notification.permission === "granted"

/**
 * What notifications do by themselves, mounted once by the shell:
 * - a notification that arrives while Daive is open shows as a toast, unless it is about the page
 *   I look at, which reads it at once; what arrived while Daive was closed stays in the bell;
 * - the desk, when I look at it, already shows what waits for me: a notification that has a line
 *   there makes no toast and stays unread;
 * - what is shown without being read (`useShowing` with `glance`) makes no toast and stays
 *   unread while the window has the focus; without it, it toasts as anywhere else;
 * - while Daive is not in front, the browser shows it too, when I asked for it in Settings ›
 *   Notifications and the browser allows it;
 * - the page I look at reads the unread notifications about it, as soon as the tab is visible:
 *   `MarkNotificationsRead({ href })` on each page, `ids` for the ones that arrive meanwhile.
 */
export const NoticeEffects = () => {
  const t = useT(NotificationsWebMessages)
  const text = useText()
  const { plugins } = useSlots()
  const path = usePath()
  const visible = useVisible()
  const notifications = useAtomValue(notificationsAtom)
  const preferences = useAtomValue(preferencesAtom)
  const browser = AsyncResult.isSuccess(preferences) && preferences.value.notifications.browser
  const markRead = useAtomSet(markNotificationsReadAtom)
  const worded = useWorded()
  const seen = useRef<ReadonlySet<string> | null>(null)
  const list = AsyncResult.isSuccess(notifications) ? notifications.value : null
  // The sessions a panel shows beside the page, and what a plugin shows: looked at too.
  const shownIds = useAtomValue(shownSessionsAtom)
  const showing = useAtomValue(showingAtom)
  const shownKey = placesShown(shownIds, showing).join("\n")
  const shown = useMemo(() => (shownKey === "" ? [] : shownKey.split("\n")), [shownKey])
  // What is shown without being read (a tile I did not open): quiet while the window has the
  // focus, never read; apart from what is shown.
  const glanced = useAtomValue(glancingAtom)
  // What already has a line on the desk, under my eyes on `/` or over the page: no toast for it.
  const deskItems = useAtomValue(deskItemsAtom)
  const deskOver = useAtomValue(deskOverlayAtom)
  const things = useAtomValue(thingLookupAtom)
  const sourceName = (source: string) =>
    source === CORE_SOURCE ? t("core") : (plugins.find(({ id }) => id === source)?.name ?? source)

  // New ones: a toast, or read at once when they are about this page. A notice toasts once its
  // words are here, which may be a moment after it: this runs again when they come.
  // It runs on a new list or new words only; the rest is read as it is then.
  useEffect(() => {
    if (list === null) return
    const plan = noticePlan(
      seen.current,
      list,
      path,
      visible,
      shown,
      worded,
      (notification) =>
        ((path === "/" || deskOver) && noticeHasLine(deskItems, notification, things)) ||
        isGlanced(notification, glanced, document.hasFocus()),
    )
    seen.current = plan.seen
    if (plan.read.length > 0) markRead({ payload: { ids: plan.read } })
    for (const notification of browserNotices(plan.toast, {
      visible,
      focused: document.hasFocus(),
      on: browser,
      granted: browserGranted(),
    })) {
      const source = sourceName(notification.source)
      const shownNotice = new Notification(text(notification.title), {
        body: notification.body === null ? source : `${text(notification.body)} · ${source}`,
        tag: notification.key ?? notification.id,
      })
      const href = notification.href
      shownNotice.onclick = () => {
        window.focus()
        if (href !== null) window.location.assign(hrefOf(href))
        shownNotice.close()
      }
    }
    // A toast is the notice's whole card: its icon, body, time and source.
    for (const notification of plan.toast) {
      const key = `notice:${notification.id}`
      toast({
        key,
        tone: TONE_OF_LEVEL[notification.level],
        title: text(notification.title),
        content: (
          <NoticeCard
            notification={notification}
            opens="button"
            removable={false}
            tinted={false}
            onOpen={() => dismissToast(key)}
          />
        ),
      })
    }
  }, [list, worded])

  // What I look at is read, judged by the server on the page's address: it holds every
  // notification, not only the ones this list shows.
  useEffect(() => {
    if (!visible) return
    markRead({ payload: { href: path } })
    for (const place of shown) markRead({ payload: { href: place } })
  }, [path, visible, shown, markRead])

  // What arrives about the page I look at is read too; its toasts leave.
  useEffect(() => {
    if (list === null) return
    const ids = readOnView(list, path, visible, shown)
    if (ids.length === 0) return
    markRead({ payload: { ids } })
    for (const id of ids) dismissToast(`notice:${id}`)
  }, [list, path, visible, shown, markRead])

  return null
}
