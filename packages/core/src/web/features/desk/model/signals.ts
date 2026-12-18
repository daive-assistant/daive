import type { AttentionItem, Notification } from "@daive/sdk/contracts"

/**
 * What the desk shows outside the page: the tab's icon (the hourglass) and the mark in its title.
 * Only numbers and times, never a word from elsewhere: a tab's title is seen in a screen share.
 * Pure.
 */

/** How long before the stop the ring starts to empty: ten minutes, whatever the delay set. */
export const RING_WINDOW = 10 * 60_000

/** The ring is drawn by steps of one twentieth. */
export const RING_STEPS = 20

/** The longest a timer is set for: below what a browser holds (`setTimeout`'s 32 bits). */
const LONGEST_WAIT = 60_000

/** How often the ring is drawn again while a stop is less than ten minutes away. */
export const RING_REDRAW = 15_000

/** What the icon draws: the number, and how much of the ring is left (`null`: no stop to wait for). */
export interface HourglassState {
  /** `7`, or `9+` beyond nine. */
  readonly label: string
  /** The twentieths of the ring still full, 20 (ten minutes or more) down to 0 (the stop). */
  readonly steps: number | null
}

/** The number the icon shows: `9+` beyond nine. */
export const iconLabelOf = (count: number): string => (count > 9 ? "9+" : String(count))

/**
 * The twentieths of the ring still full at `now`: all of them at ten minutes or more, none at the
 * stop (and after it). `null` when nothing expires: the disc has no ring.
 */
export const ringStepsOf = (deadline: number | null, now: number): number | null => {
  if (deadline === null) return null
  const left = Math.min(Math.max(deadline - now, 0), RING_WINDOW)
  return Math.ceil((left / RING_WINDOW) * RING_STEPS)
}

/** The hourglass for `count` things that wait and the soonest stop; `null` at rest (the mark). */
export const hourglassOf = (
  count: number | null,
  deadline: number | null,
  now: number,
): HourglassState | null =>
  count === null || count === 0
    ? null
    : { label: iconLabelOf(count), steps: ringStepsOf(deadline, now) }

/**
 * When to draw the ring again: every 15 seconds once the stop is less than ten minutes away; before
 * that, when it comes within ten minutes. `null` with no stop to wait for, or once it is past.
 */
export const redrawDelayOf = (deadline: number | null, now: number): number | null => {
  if (deadline === null) return null
  const left = deadline - now
  if (left <= 0) return null
  return left > RING_WINDOW ? Math.min(left - RING_WINDOW, LONGEST_WAIT) : RING_REDRAW
}

/**
 * Whether a notification has a line on the desk: a core notice is a line itself (`notice:<id>`), or
 * its line leads to the same place. A plugin's never does: no line of a plugin's in v1.
 */
export const noticeHasLine = (
  items: ReadonlyArray<AttentionItem>,
  notification: Pick<Notification, "id" | "source" | "href">,
): boolean =>
  notification.source === "core" &&
  items.some(
    (item) =>
      item.id === `notice:${notification.id}` ||
      (notification.href !== null && item.href === notification.href),
  )
