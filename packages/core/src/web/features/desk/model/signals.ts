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

/** How deep a chain of parents is followed to its root, as the server does. */
const ROOT_DEPTH = 16

/** What tells the thing a line belongs to: each session's run, each run's parent. */
export interface ThingLookup {
  readonly runOfSession: (session: string) => string | null
  readonly parentOf: (run: string) => string | null
}

/** The run of which `id` is a step, as far as the runs known say, else `id`. */
const rootOf = (lookup: ThingLookup, id: string): string => {
  let current = id
  for (let depth = 0; depth < ROOT_DEPTH; depth++) {
    const parent = lookup.parentOf(current)
    if (parent === null) return current
    current = parent
  }
  return current
}

/** The root run a line belongs to: its run's, or its session's run's; `null` for none. */
export const rootRunOf = (item: AttentionItem, lookup: ThingLookup): string | null => {
  const source = item.source
  if (source._tag === "Run") return rootOf(lookup, source.id)
  const session =
    source._tag === "Request" ? source.session : source._tag === "Session" ? source.id : null
  const run = session === null ? null : lookup.runOfSession(session)
  return run === null ? null : rootOf(lookup, run)
}

/** The key of the core's notices about the run `id` (`run:<id>`). */
const RUN_KEY = "run:"

/**
 * Whether a notification has a line on the desk: a core notice is a line itself (`notice:<id>`),
 * its line leads to the same place, or it is about a run (`run:<root>`) and a line belongs to that
 * run: one of its waits, a step's, or a request of a session it opened. A plugin's never does: no
 * line of a plugin's in v1.
 */
export const noticeHasLine = (
  items: ReadonlyArray<AttentionItem>,
  notification: Pick<Notification, "id" | "source" | "href" | "key">,
  lookup: ThingLookup,
): boolean => {
  if (notification.source !== "core") return false
  const run = notification.key?.startsWith(RUN_KEY) === true
    ? notification.key.slice(RUN_KEY.length)
    : null
  return items.some(
    (item) =>
      item.id === `notice:${notification.id}` ||
      (notification.href !== null && item.href === notification.href) ||
      (run !== null && rootRunOf(item, lookup) === run),
  )
}
