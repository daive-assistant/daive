import type { Notification, NotificationLevel } from "@daive/sdk/contracts"

/**
 * What the shell does with notifications: which are about the page I look at (read at once, no
 * toast), which new ones become toasts or browser notices, how the bell groups them by day, what
 * the page shows for its filters. Pure.
 */

/** The path of a route without its query: `/sessions/a?request=r` → `/sessions/a`. */
const pathOf = (route: string): string => {
  const at = route.indexOf("?")
  const path = at === -1 ? route : route.slice(0, at)
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path
}

/**
 * Whether a notification that leads to `href` is about the page at `path`: the same page, or a
 * page under it (a session's Changes tab is still the session). Home is about nothing.
 */
export const isAbout = (href: string | null, path: string): boolean => {
  if (href === null) return false
  const target = pathOf(href)
  const here = pathOf(path)
  if (target === "/" || target === "") return false
  return here === target || here.startsWith(`${target}/`)
}

/** Whether `href` leads to the page at `path`, or to one of the places `shown` beside it. */
const isAboutShown = (href: string | null, path: string, shown: ReadonlyArray<string>) =>
  isAbout(href, path) || shown.some((place) => isAbout(href, place))

/**
 * The unread notifications that what I look at reads at once: about the page at `path`, or about
 * what a panel `shown` on it, while the tab is visible.
 */
export const readOnView = (
  notifications: ReadonlyArray<Notification>,
  path: string,
  visible: boolean,
  shown: ReadonlyArray<string> = [],
): ReadonlyArray<string> =>
  visible
    ? notifications
        .filter(
          (notification) =>
            notification.readAt === null && isAboutShown(notification.href, path, shown),
        )
        .map(({ id }) => id)
    : []

/** At most four toasts on screen; the oldest leave first. */
export const MAX_NOTICE_TOASTS = 4

/**
 * What to do with the notifications that arrived since `seen` (the ids already known; `null`
 * before the first list, whose notifications are the catch-up and stay in the bell):
 * - those about the page I look at, or about what a panel `shown` on it, are read at once,
 *   without a toast;
 * - the other unread ones are toasted, the newest last, four at most, once their words are here
 *   (`worded`): a plugin's notices may come before its catalogs do, and a toast's title is
 *   rendered once. One still waiting is left out of the next `seen`, so that it toasts when its
 *   words come;
 * - those `quiet` (which already have a line on the desk, when it is under my eyes) make no toast
 *   and stay unread, while the tab is visible: a hidden tab changes nothing, they toast and the
 *   browser tells them.
 */
export const noticePlan = (
  seen: ReadonlySet<string> | null,
  notifications: ReadonlyArray<Notification>,
  path: string,
  visible: boolean,
  shown: ReadonlyArray<string> = [],
  worded: (notification: Notification) => boolean = () => true,
  quiet: (notification: Notification) => boolean = () => false,
): {
  readonly toast: ReadonlyArray<Notification>
  readonly read: ReadonlyArray<string>
  /** The `seen` of the next list. */
  readonly seen: ReadonlySet<string>
} => {
  const ids = (list: ReadonlyArray<Notification>) => new Set(list.map(({ id }) => id))
  if (seen === null) return { toast: [], read: [], seen: ids(notifications) }
  const fresh = notifications.filter(
    (notification) => !seen.has(notification.id) && notification.readAt === null,
  )
  const here = fresh.filter(
    (notification) => visible && isAboutShown(notification.href, path, shown),
  )
  const quieted = fresh.filter(
    (notification) => visible && !here.includes(notification) && quiet(notification),
  )
  const elsewhere = fresh
    .filter((notification) => !here.includes(notification) && !quieted.includes(notification))
    .toSorted((a, b) => a.at - b.at)
  const waiting = new Set(elsewhere.filter((notification) => !worded(notification)))
  return {
    toast: elsewhere.filter((one) => !waiting.has(one)).slice(-MAX_NOTICE_TOASTS),
    read: here.map(({ id }) => id),
    seen: ids(notifications.filter((one) => !waiting.has(one))),
  }
}

/**
 * Which of the new notifications the browser shows itself: those that toast while Daive is not in
 * front (its tab hidden, or another window over it), when the switch is on and the browser allows
 * it.
 */
export const browserNotices = (
  toasted: ReadonlyArray<Notification>,
  options: {
    readonly visible: boolean
    readonly focused: boolean
    readonly on: boolean
    readonly granted: boolean
  },
): ReadonlyArray<Notification> =>
  (options.visible && options.focused) || !options.on || !options.granted ? [] : toasted

/** The day groups of the bell and the page. */
export type DayGroup = "today" | "yesterday" | "earlier"

const startOfDay = (at: number): number => {
  const date = new Date(at)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

/** `notifications` (the latest first) cut by day, in the local time zone; empty groups left out. */
export const byDay = <A extends { readonly at: number }>(
  notifications: ReadonlyArray<A>,
  now: number,
): ReadonlyArray<{ readonly day: DayGroup; readonly items: ReadonlyArray<A> }> => {
  const today = startOfDay(now)
  const yesterday = startOfDay(today - 1)
  const dayOf = (at: number): DayGroup =>
    at >= today ? "today" : at >= yesterday ? "yesterday" : "earlier"
  const groups: Array<{ day: DayGroup; items: Array<A> }> = []
  for (const notification of notifications) {
    const day = dayOf(notification.at)
    const last = groups.at(-1)
    if (last?.day === day) last.items.push(notification)
    else groups.push({ day, items: [notification] })
  }
  return groups
}

/** The tone of a level: never told by color alone, the icon and the words go with it. */
export const TONE_OF_LEVEL: Readonly<
  Record<NotificationLevel, "neutral" | "success" | "waiting" | "danger">
> = {
  info: "neutral",
  success: "success",
  attention: "waiting",
  error: "danger",
}

/** The filter of the page (`?filter=`): unread only, or all. */
export type ReadFilter = "unread" | "all"

/** The notifications the page shows for its filters (`?filter=` and `?plugin=`). */
export const filterNotifications = (
  notifications: ReadonlyArray<Notification>,
  filter: ReadFilter,
  source: string | null,
): ReadonlyArray<Notification> =>
  notifications.filter(
    (notification) =>
      (filter === "all" || notification.readAt === null) &&
      (source === null || notification.source === source),
  )

/**
 * The places looked at beside the page: the conversations a panel shows (`/sessions/<id>`) and
 * what a plugin says it shows (`useShowing`), each once, in a stable order.
 */
export const placesShown = (
  sessions: ReadonlyArray<string>,
  showing: ReadonlyArray<string>,
): ReadonlyArray<string> =>
  [...new Set([...sessions.map((id) => `/sessions/${id}`), ...showing])].toSorted()

/**
 * Whether a notification is quiet because a place shown without being read (`useShowing` with
 * `glance`, a tile with `marksRead: false`) is about it: only while the window has the focus. It
 * makes no toast and stays unread; without the focus, it toasts as anywhere else.
 */
export const isGlanced = (
  notification: Notification,
  glanced: ReadonlyArray<string>,
  focused: boolean,
): boolean => focused && glanced.some((place) => isAbout(notification.href, place))

/**
 * The session a notification is about, read from where it leads (`/sessions/<id>`, with or without
 * a query): the core's session notices show the session's status as it is now. `null` for any
 * other place; the id still encoded as the route has it.
 */
export const sessionOfHref = (href: string | null): string | null => {
  if (href === null) return null
  const match = /^\/sessions\/([^/?]+)$/.exec(pathOf(href))
  return match?.[1] ?? null
}
