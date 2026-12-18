import {
  type EventCursor,
  type EventMatch,
  type SessionSleep,
  SLEEP_LIMITS,
  type SleepCancelledWhy,
  type Wake,
  type WakeFacts,
} from "@daive/sdk/contracts"

/**
 * Claude's sleep, as `SessionsLive` keeps it: pure transitions, like `parking.ts`.
 *
 * ```
 * (none) ──sleep──► armed ──end of turn──► asleep ──event, deadline──► due ──a place, no pause──► (turn)
 *                     │                       │                          │
 *                     └ stop, failure, tasks ─┴── I write, × ────────────┴──► (none)
 *                                             └── deadline + 24 h ──► overslept ──Wake now──► due
 * ```
 */

/** How late a deadline may ring before the session no longer wakes up alone. */
export const OVERSLEPT_MS = SLEEP_LIMITS.lateHours * 3_600_000

/** A new sleep's id from random hex: `s-1f3a9c2e`. */
export const sleepIdOf = (random: string): string =>
  `s-${random
    .replace(/[^0-9a-f]/gi, "")
    .slice(0, 8)
    .toLowerCase()
    .padEnd(8, "0")}`

/** Why `sleep_until` does not arm: what Claude reads instead (`SLEEP_TEXTS`). */
export type SleepRefusal =
  | { readonly _tag: "Background"; readonly count: number }
  | { readonly _tag: "InARow"; readonly count: number }
  | { readonly _tag: "Happened"; readonly at: number; readonly facts: WakeFacts }

/**
 * Whether a call of `sleep_until` is refused: tasks still run in the background (they wake Claude
 * already), Daive opened `SLEEP_LIMITS.inARow` turns alone in a row, or the event it would wait for
 * already happened since `from`.
 */
export const sleepRefusalOf = (input: {
  readonly background: number
  readonly wakesInARow: number
  readonly happened: { readonly at: number; readonly facts: WakeFacts } | null
}): SleepRefusal | null => {
  if (input.background > 0) return { _tag: "Background", count: input.background }
  if (input.wakesInARow >= SLEEP_LIMITS.inARow) return { _tag: "InARow", count: input.wakesInARow }
  if (input.happened !== null) return { _tag: "Happened", ...input.happened }
  return null
}

/** The sleep a call arms: it falls asleep when the turn ends. */
export const armedSleepOf = (input: {
  readonly id: string
  readonly until: EventMatch | null
  readonly about: string | null
  readonly deadline: number
  readonly from: EventCursor
}): SessionSleep => ({
  id: input.id,
  until: input.until,
  about: input.until === null ? null : input.about,
  deadline: input.deadline,
  from: input.from,
  state: "armed",
  since: null,
  held: null,
  lost: false,
  wake: null,
})

/** How the turn of an armed sleep ended. */
export interface TurnEnd {
  /** Messages wait for the next turn: they go, and the sleep is cancelled. */
  readonly queued: boolean
  readonly failed: boolean
  readonly stopped: boolean
  /** Tasks still run in the background: they wake Claude already. */
  readonly background: boolean
}

export type SleepAfterTurn =
  | { readonly _tag: "Sleep"; readonly sleep: SessionSleep }
  | { readonly _tag: "Cancel"; readonly why: SleepCancelledWhy }

/**
 * What an armed sleep becomes when its turn ends at `now`: asleep, or due at once when its wake
 * came while it was armed; cancelled when I stopped it, it failed, I wrote meanwhile or tasks
 * still run.
 */
export const sleepAfterTurn = (sleep: SessionSleep, end: TurnEnd, now: number): SleepAfterTurn => {
  if (end.stopped) return { _tag: "Cancel", why: "stopped" }
  if (end.failed) return { _tag: "Cancel", why: "failed" }
  if (end.queued) return { _tag: "Cancel", why: "wrote" }
  if (end.background) return { _tag: "Cancel", why: "background" }
  return {
    _tag: "Sleep",
    sleep: { ...sleep, state: sleep.wake === null ? "asleep" : "due", since: now, held: null },
  }
}

/**
 * What `sleep` becomes when `wake` comes for the sleep `sleepId`; `null` when nothing changes: it
 * is another sleep (two causes at once, one wins), or it is due already. Armed, the wake is kept
 * for the end of its turn. A deadline more than `OVERSLEPT_MS` late leaves it overslept: it waits
 * for me. Overslept, only I wake it.
 */
export const wokenSleep = (
  sleep: SessionSleep | null,
  sleepId: string,
  wake: Wake,
): SessionSleep | null => {
  if (sleep === null || sleep.id !== sleepId) return null
  switch (sleep.state) {
    case "armed":
      return sleep.wake === null ? { ...sleep, wake } : null
    case "asleep":
      return wake._tag === "Deadline" && wake.lateMs > OVERSLEPT_MS
        ? { ...sleep, state: "overslept", wake, held: null }
        : { ...sleep, state: "due", wake, held: null }
    case "overslept":
      return wake._tag === "Me" ? { ...sleep, state: "due", wake, held: null } : null
    case "due":
      return null
  }
}

/** A note as it is kept: no `<` nor `>`, at most `SLEEP_LIMITS.note` characters. */
export const keptNoteOf = (note: string): string =>
  note.replace(/[<>]/g, "").trim().slice(0, SLEEP_LIMITS.note)

/** When `sleep` became due, for the order of the wakes: its event, its deadline, me first. */
export const dueAtOf = (sleep: SessionSleep): number => {
  const wake = sleep.wake
  if (wake === null) return sleep.deadline
  switch (wake._tag) {
    case "Event":
      return wake.at
    case "Deadline":
      return sleep.deadline
    case "Me":
      return 0
  }
}

/** `sleep` with `held` as the pass of the wakes found it; the same object when nothing moved. */
export const heldAs = (sleep: SessionSleep, held: SessionSleep["held"]): SessionSleep =>
  sleep.held === held ? sleep : { ...sleep, held }

/**
 * What the alarm of a sleep is set from: nothing at or before this rings. Its fall asleep, but a
 * deadline already behind it still rings.
 */
export const alarmSinceOf = (sleep: SessionSleep): number =>
  Math.min(sleep.since ?? sleep.deadline - 1, sleep.deadline - 1)

/**
 * Whether an event at `at` counts for a sleep that listens from `from`: after it. Two events never
 * share a moment (`nextEventAt`), so the moment alone orders them.
 */
export const afterCursor = (at: number, from: EventCursor): boolean => at > from.at

/** The point of the journal just before `at`: every event from `at` on counts. */
export const cursorBefore = (at: number): EventCursor => ({ at: at - 1, id: "" })
