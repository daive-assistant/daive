import { Schema } from "effect"
import { EventCursor, EventName } from "../events/Event.ts"
import { EntityRef } from "../store/Entity.ts"

/**
 * Claude's sleep: a session that gives its place back until something happens. Claude calls the
 * core's tool `sleep_until` (`core_sleep_until` in full) last in a turn; once that turn ends, its
 * process is closed and it waits, without a process, for an event or for its deadline, whichever
 * comes first. Then it wakes up with a message of its own (`wakeText.ts`), in my default mode at
 * most. What waits is a point in the journal of the events (`from`) and an alarm of the clock.
 */

/**
 * The bounds of a sleep: its deadline (1 minute to 7 days), its note, the turns Daive may open
 * alone in a row (wakes and letters, `Session.wakesInARow`), and how late a wake may be before it
 * no longer starts alone (hours).
 */
export const SLEEP_LIMITS = {
  minMinutes: 1,
  maxMinutes: 10_080,
  note: 2_000,
  inARow: 24,
  lateHours: 24,
} as const

/** The full name of the core's tool, as a session's spec names it (`daiveTools`). */
export const SLEEP_TOOL_NAME = "core_sleep_until"

/**
 * How the answer of `sleep_until` starts when the session will fall asleep: anything else (it
 * already happened, a refusal) leaves it awake. The card of the call reads it.
 */
export const SLEEP_ARMED_ANSWER = "You will fall asleep when this turn ends"

/**
 * One event to wait for: its name, what it is about (`null`: any), a filter on its fields in the
 * text of `contracts/filters/filter.ts` (`pipeline:failed`; `""` lets every one through).
 */
export const EventMatch = Schema.Struct({
  name: EventName,
  entity: Schema.NullOr(EntityRef),
  where: Schema.String,
})
export type EventMatch = typeof EventMatch.Type

/** Why a sleep is due: what the event told, by fields Claude may read. */
export const WakeFacts = Schema.Record(
  Schema.String,
  Schema.Union([Schema.String, Schema.Number, Schema.Boolean]),
)
export type WakeFacts = typeof WakeFacts.Type

/** What woke it: an event (its id, name, time and facts), the deadline, or me ("Wake now"). */
export const Wake = Schema.Union([
  Schema.TaggedStruct("Event", {
    id: Schema.String,
    name: EventName,
    at: Schema.Number,
    facts: WakeFacts,
  }),
  Schema.TaggedStruct("Deadline", {
    lateMs: Schema.Number,
    why: Schema.Literals(["onTime", "off", "asleep"]),
  }),
  Schema.TaggedStruct("Me", {}),
])
export type Wake = typeof Wake.Type

/**
 * - `armed`: Claude called the tool; it falls asleep when its turn ends.
 * - `asleep`: no process; it waits for its event or its deadline.
 * - `due`: time to wake up; it waits for a place (one is always mine) or for the automations to
 *   resume (`held`).
 * - `overslept`: its deadline passed more than `SLEEP_LIMITS.lateHours` ago (Daive off, the
 *   machine asleep): it does not wake up alone, it waits for me.
 */
export const SleepState = Schema.Literals(["armed", "asleep", "due", "overslept"])
export type SleepState = typeof SleepState.Type

/** Claude's wait, as every view may show it: never its note. */
export const SessionSleep = Schema.Struct({
  /** `s-1f3a9c2e`: names its alarm, and makes a wake idempotent. */
  id: Schema.String,
  until: Schema.NullOr(EventMatch),
  /** The target as its plugin says it (`team/api!42`), for people. */
  about: Schema.NullOr(Schema.String),
  /** Epoch ms: it wakes up then at the latest. */
  deadline: Schema.Number,
  /** The events after this point of the journal count. */
  from: EventCursor,
  state: SleepState,
  /** When it fell asleep; `null` while armed. */
  since: Schema.NullOr(Schema.Number),
  /** Why a due one has not started: no free place beside mine, or the automations are paused. */
  held: Schema.NullOr(Schema.Literals(["place", "paused"])),
  /** Its event is no longer declared: only the deadline wakes it. */
  lost: Schema.Boolean,
  /** Why it is due, until its message is sent. */
  wake: Schema.NullOr(Wake),
})
export type SessionSleep = typeof SessionSleep.Type

/**
 * What I ask of a message that leaves later ("Send when…"): the event it waits for (`null`: it
 * leaves at `deadline` itself), what that is about, for people, the deadline, and what happens
 * then when its event did not come: it leaves anyway (`send`), or it waits for me (`ask`).
 */
export const SendWhenRequest = Schema.Struct({
  until: Schema.NullOr(EventMatch),
  about: Schema.NullOr(Schema.String),
  /** Epoch ms: at most `SLEEP_LIMITS.maxMinutes` from now. */
  deadline: Schema.Number,
  atDeadline: Schema.Literals(["send", "ask"]),
})
export type SendWhenRequest = typeof SendWhenRequest.Type

/**
 * A queued message that leaves when something happens, kept on disk with the queue: once its
 * event comes (or its deadline, with `atDeadline: "send"`), it is a message of mine like any
 * other. Writing to the session leaves it alone, and so does stopping a turn.
 */
export const SendWhen = Schema.Struct({
  ...SendWhenRequest.fields,
  /** The events after this point of the journal count. */
  from: EventCursor,
  /** Its event did not come in time (or Daive was off a day): it waits for me. */
  expired: Schema.Boolean,
})
export type SendWhen = typeof SendWhen.Type

/** Why a sleep ended without its wake-up message: I wrote, I cancelled or stopped it, its turn failed, tasks still ran. */
export const SleepCancelledWhy = Schema.Literals([
  "wrote",
  "cancelled",
  "stopped",
  "failed",
  "background",
])
export type SleepCancelledWhy = typeof SleepCancelledWhy.Type

/** What Claude gives `sleep_until`, as the model reads it. */
export const SleepUntilParameters = Schema.Struct({
  minutes: Schema.Int.annotate({
    description: "The deadline, in minutes from now: 1 to 10080 (7 days). Always required.",
  }),
  event: Schema.optionalKey(
    Schema.String.annotate({
      description:
        "The full name of the event to wait for, e.g. gitlab.merge_request.pipelineFinished.",
    }),
  ),
  about: Schema.optionalKey(
    Schema.String.annotate({
      description: "What the event is about: a reference or a link, e.g. team/api!42.",
    }),
  ),
  where: Schema.optionalKey(
    Schema.String.annotate({
      description: "A filter on the event's fields, e.g. pipeline:failed. Empty: any.",
    }),
  ),
  since: Schema.optionalKey(
    Schema.Literals(["turn", "now"]).annotate({
      description:
        "Count the events from the start of this turn (turn, the default) or from now (now).",
    }),
  ),
  note: Schema.String.annotate({
    description: "What to do on waking, for yourself.",
  }),
})
export type SleepUntilParameters = typeof SleepUntilParameters.Type

/** Whether a session in `state` is asleep, due or overslept: it has no turn, and waits to wake. */
export const isSleeping = (sleep: SessionSleep | null | undefined): boolean =>
  sleep !== null && sleep !== undefined && sleep.state !== "armed"
