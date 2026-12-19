import {
  type EntityRef,
  type EventKind,
  type QueuedMessage,
  type SendWhenRequest,
  type Session,
  type SessionSleep,
  type SessionTarget,
  type Text,
  targetKey,
} from "@daive/sdk/contracts"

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

const HOUR = 3_600_000

/** "At the latest" of "Send when…": how long its event may take. */
export const LATEST_CHOICES = [
  { value: "1h", ms: HOUR },
  { value: "4h", ms: 4 * HOUR },
  { value: "24h", ms: 24 * HOUR },
  { value: "7d", ms: 7 * 24 * HOUR },
] as const
export type Latest = (typeof LATEST_CHOICES)[number]["value"]
export const DEFAULT_LATEST: Latest = "24h"

/** "then": what happens at the deadline when the event did not come. */
export type AtDeadline = SendWhenRequest["atDeadline"]
export const DEFAULT_AT_DEADLINE: AtDeadline = "ask"

/** One event "Send when…" offers: a kind of event that happens to a target of the session. */
export interface SendWhenChoice {
  /** `<target key>|<event name>`. */
  readonly key: string
  readonly target: { readonly ref: EntityRef; readonly label: string }
  readonly event: { readonly name: string; readonly label: Text }
}

/** The events of one target, under its label. */
export interface SendWhenGroup {
  readonly target: { readonly ref: EntityRef; readonly label: string }
  readonly choices: ReadonlyArray<SendWhenChoice>
}

/**
 * What "Send when…" offers: for each target the session works on, the events the plugins declare
 * for its kind (`EventKind.entity`), whose label, name or target says every word `typed` says
 * (`labelOf` gives a kind's label as read). No target, or no such event: nothing.
 */
export const sendWhenChoicesOf = (
  targets: ReadonlyArray<SessionTarget>,
  kinds: ReadonlyArray<EventKind>,
  typed: string,
  labelOf: (kind: EventKind) => string,
): ReadonlyArray<SendWhenGroup> => {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  const seen = new Set<string>()
  const groups: Array<SendWhenGroup> = []
  for (const { target: summary } of targets) {
    const key = targetKey(summary.ref)
    if (seen.has(key)) continue
    seen.add(key)
    const target = { ref: summary.ref, label: summary.label }
    const choices = kinds
      .filter((kind) => kind.entity === summary.ref.kind)
      .filter((kind) => {
        const said = `${labelOf(kind)} ${kind.name} ${summary.label}`.toLowerCase()
        return words.every((word) => said.includes(word))
      })
      .map(
        (kind): SendWhenChoice => ({
          key: `${key}|${kind.name}`,
          target,
          event: { name: kind.name, label: kind.label },
        }),
      )
    if (choices.length > 0) groups.push({ target, choices })
  }
  return groups
}

/** What `SendToSession` gets for `choice`: its event on its target, by `now + latest`, then. */
export const sendWhenRequestOf = (
  choice: SendWhenChoice,
  latest: Latest,
  then: AtDeadline,
  now: number,
): SendWhenRequest => ({
  until: { name: choice.event.name, entity: choice.target.ref, where: "" },
  about: choice.target.label,
  deadline: now + (LATEST_CHOICES.find((one) => one.value === latest)?.ms ?? 24 * HOUR),
  atDeadline: then,
})

/**
 * "Edit" of a message sent "when": the choice, the latest and the then it was queued with, to open
 * "Send when…" on again. Its latest is the nearest of `LATEST_CHOICES`.
 */
export const sendWhenAgainOf = (
  message: QueuedMessage,
): { readonly choice: string | null; readonly latest: Latest; readonly atDeadline: AtDeadline } => {
  const when = message.when
  if (when === undefined) {
    return { choice: null, latest: DEFAULT_LATEST, atDeadline: DEFAULT_AT_DEADLINE }
  }
  const span = when.deadline - message.at
  const nearest = LATEST_CHOICES.reduce((best, one) =>
    Math.abs(one.ms - span) < Math.abs(best.ms - span) ? one : best,
  )
  const until = when.until
  return {
    choice:
      until === null || until.entity === null ? null : `${targetKey(until.entity)}|${until.name}`,
    latest: nearest.value,
    atDeadline: when.atDeadline,
  }
}

/** A queued message as its row says it: in its turn, or "when" something happens. */
export type QueuedLook =
  | { readonly kind: "turn" }
  | {
      readonly kind: "when" | "expired"
      /** The event's name; `null`: at a time. */
      readonly event: string | null
      readonly about: string | null
      readonly deadline: number
    }

export const queuedLookOf = (message: QueuedMessage): QueuedLook => {
  const when = message.when
  if (when === undefined) return { kind: "turn" }
  return {
    kind: when.expired ? "expired" : "when",
    event: when.until?.name ?? null,
    about: when.about,
    deadline: when.deadline,
  }
}
