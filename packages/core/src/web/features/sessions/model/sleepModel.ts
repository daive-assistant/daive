import type { Session, SessionSleep } from "@daive/sdk/contracts"

/**
 * What the band above the composer of a session Claude put to sleep says, and what it offers
 * (`SleepStrip`): one state per row of the spec's table. Pure: the band draws it, the tests read it.
 *
 * - `armed`: the turn still runs; it falls asleep when it ends. Cancel.
 * - `asleep`: it waits for its event (`event`, on `about`) or its deadline, in `deadline - now`.
 * - `lost`: asleep, but its event is no longer declared: only its deadline wakes it.
 * - `waking`: due, about to start.
 * - `place`: due, waiting for a free place (one is always mine).
 * - `paused`: due, the automations are paused.
 * - `overslept`: its deadline passed a day ago or more: it did not wake up alone. Discard.
 */
export type SleepStrip =
  | {
      readonly kind: "armed"
      readonly event: string | null
      readonly about: string | null
      readonly deadline: number
    }
  | {
      readonly kind: "asleep"
      readonly event: string | null
      readonly about: string | null
      readonly deadline: number
    }
  | {
      readonly kind: "lost"
      readonly event: string
      /** The plugin the event was declared by: the first part of its name. */
      readonly plugin: string
      readonly deadline: number
    }
  | { readonly kind: "waking" | "place" | "paused" }
  | { readonly kind: "overslept"; readonly deadline: number }

/** What a strip's state offers: Cancel while armed, Wake now and × asleep, Discard overslept. */
export type SleepAction = "cancel" | "wake" | "discard"

/** The actions of a strip, in their reading order. */
export const sleepActionsOf = (strip: SleepStrip): ReadonlyArray<SleepAction> => {
  switch (strip.kind) {
    case "armed":
      return ["cancel"]
    case "overslept":
      return ["wake", "discard"]
    default:
      return ["wake", "cancel"]
  }
}

/**
 * The band of `session`, `null` when Claude does not sleep. The distance to its deadline is the
 * band's `Countdown`, redrawn alone: the state does not depend on the time.
 */
export const sleepStripOf = (session: {
  readonly sleep?: SessionSleep | null | undefined
}): SleepStrip | null => {
  const sleep = session.sleep
  if (sleep === null || sleep === undefined) return null
  const event = sleep.until?.name ?? null
  switch (sleep.state) {
    case "armed":
      return { kind: "armed", event, about: sleep.about, deadline: sleep.deadline }
    case "asleep":
      if (sleep.lost && event !== null) {
        return {
          kind: "lost",
          event,
          plugin: event.split(".")[0] ?? event,
          deadline: sleep.deadline,
        }
      }
      return { kind: "asleep", event, about: sleep.about, deadline: sleep.deadline }
    case "due":
      return { kind: sleep.held === null ? "waking" : sleep.held }
    case "overslept":
      return { kind: "overslept", deadline: sleep.deadline }
  }
}

/** When a sleeping session wakes at the latest, for the lists ("in 33 min"); `null` otherwise. */
export const wakesAtOf = (session: Pick<Session, "sleep">): number | null => {
  const sleep = session.sleep
  return sleep !== null && sleep !== undefined && sleep.state === "asleep" ? sleep.deadline : null
}

/** Why it woke up, from the message it received (`wakeMessageOf`): the sentence after "Why now: ". */
export const wakeWhyOf = (text: string): string | null => {
  const found = /Why now: (.+?)\.?\n/.exec(text)
  return found?.[1] ?? null
}
