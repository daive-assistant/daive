/**
 * When something starts, as a person says it, and what to do with a time Daive could not keep. The
 * clock and every screen that shows a schedule read these; the next time is always computed again
 * (`times.ts`), never kept.
 */
import { Schema } from "effect"

/** A wall time of day, `HH:MM` on 24 hours: "09:00", "17:30". */
export const TimeOfDay = Schema.String.check(Schema.isPattern(/^([01]\d|2[0-3]):[0-5]\d$/))
export type TimeOfDay = typeof TimeOfDay.Type

export const Weekday = Schema.Literals(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])
export type Weekday = typeof Weekday.Type

/** The seven days, Monday first. */
export const WEEKDAYS: ReadonlyArray<Weekday> = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

/** When something starts, as a person says it. Wall times are the machine's, wherever it is. */
export const When = Schema.Union([
  /** One instant, epoch milliseconds. */
  Schema.TaggedStruct("Once", { at: Schema.Number }),
  /** The same wall times every day: every `minutes` of wall clock from `between[0]` (or 00:00) to `between[1]` included. */
  Schema.TaggedStruct("Every", {
    minutes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1440 })),
    between: Schema.optionalKey(Schema.Tuple([TimeOfDay, TimeOfDay])),
    days: Schema.optionalKey(Schema.NonEmptyArray(Weekday)),
  }),
  /** "Every day" is the seven days. */
  Schema.TaggedStruct("Days", {
    days: Schema.NonEmptyArray(Weekday),
    at: Schema.NonEmptyArray(TimeOfDay),
  }),
  /** A month without that day is left out: say "last" for the end of the month. */
  Schema.TaggedStruct("Monthly", {
    at: TimeOfDay,
    day: Schema.Union([
      Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 31 })),
      Schema.Literal("last"),
    ]),
  }),
  /** Five fields, no seconds. */
  Schema.TaggedStruct("Cron", { expression: Schema.String }),
])
export type When = typeof When.Type

/** What to do with a time Daive could not keep. `within`: minutes late at most; `null`: no limit. */
export const LatePolicy = Schema.Struct({
  run: Schema.Literals(["once", "skip"]),
  within: Schema.NullOr(Schema.Int.check(Schema.isGreaterThan(0))),
})
export type LatePolicy = typeof LatePolicy.Type

/** Run once, if less than 12 hours late. */
export const DEFAULT_LATE: LatePolicy = { run: "once", within: 720 }
