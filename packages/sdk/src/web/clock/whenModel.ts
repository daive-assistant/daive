/**
 * What `WhenField` and `LateField` hold, pure: the kinds of moment a person picks, the value each
 * starts with, the choices of what to do with a time Daive could not keep, and the wall times of
 * the browser's own zone a one-off moment is typed in.
 */
import type { LatePolicy, TimeOfDay, Weekday, When } from "../../contracts/index.ts"
import { WEEKDAYS, whenWordsOf } from "../../contracts/index.ts"

/** The kinds of moment, in the order the field offers them. */
export const WHEN_KINDS = ["Once", "Every", "Days", "Monthly", "Cron"] as const
export type WhenKind = (typeof WHEN_KINDS)[number]

const HOUR = 3_600_000

/** The wall time `YYYY-MM-DDTHH:MM` of `at` in the browser's zone: what a `datetime-local` holds. */
export const localInputOf = (at: number): string => {
  const date = new Date(at)
  const two = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`
}

/** The moment a `datetime-local` holds, in the browser's zone; `null` when it holds none. */
export const atOfLocalInput = (value: string): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null
  const at = new Date(value).getTime()
  return Number.isNaN(at) ? null : at
}

/** The next whole hour after `now`, an hour away at least: where a one-off moment starts. */
const nextHourOf = (now: number): number => Math.ceil((now + HOUR) / HOUR) * HOUR

/**
 * A moment of the kind `kind`, keeping of `previous` what still means something (its days, its
 * first time of day): "Every day at 09:00" becomes "Every month on the 1st at 09:00".
 */
export const whenOfKind = (kind: WhenKind, previous: When, now: number): When => {
  if (kind === previous._tag) return previous
  const days =
    previous._tag === "Days" || (previous._tag === "Every" && previous.days !== undefined)
      ? previous.days
      : undefined
  const time: TimeOfDay =
    previous._tag === "Days"
      ? (previous.at[0] ?? "09:00")
      : previous._tag === "Monthly"
        ? previous.at
        : "09:00"
  switch (kind) {
    case "Once":
      return { _tag: "Once", at: nextHourOf(now) }
    case "Every":
      return { _tag: "Every", minutes: 60, ...(days === undefined ? {} : { days }) }
    case "Days":
      return {
        _tag: "Days",
        days: days ?? ([...WEEKDAYS] as [Weekday, ...Array<Weekday>]),
        at: [time],
      }
    case "Monthly":
      return { _tag: "Monthly", day: 1, at: time }
    case "Cron":
      return { _tag: "Cron", expression: `0 ${Number(time.slice(0, 2))} * * 1-5` }
  }
}

/**
 * The days with `day` ticked or unticked, in week order. The last one left stays ticked: a moment
 * on no day never happens.
 */
export const toggledDay = (
  days: ReadonlyArray<Weekday>,
  day: Weekday,
): readonly [Weekday, ...Array<Weekday>] => {
  const next = days.includes(day) ? days.filter((one) => one !== day) : [...days, day]
  const ordered = WEEKDAYS.filter((one) => next.includes(one))
  const [first, ...rest] = ordered.length === 0 ? days : ordered
  return first === undefined ? [day] : [first, ...rest]
}

/** The times of day, `at` added (an hour after the last one), sorted, each once. */
export const withTime = (
  times: ReadonlyArray<TimeOfDay>,
): readonly [TimeOfDay, ...Array<TimeOfDay>] => {
  const last = times[times.length - 1] ?? "08:00"
  const hour = Math.min(23, Number(last.slice(0, 2)) + 1)
  const added = `${String(hour).padStart(2, "0")}:${last.slice(3)}`
  const [first, ...rest] = [...new Set([...times, added])].toSorted()
  return [first ?? added, ...rest]
}

/** The times of day without the one at `index`; the last one left stays. */
export const withoutTime = (
  times: readonly [TimeOfDay, ...Array<TimeOfDay>],
  index: number,
): readonly [TimeOfDay, ...Array<TimeOfDay>] => {
  const [first, ...rest] = times.filter((_, i) => i !== index)
  return first === undefined ? times : [first, ...rest]
}

/** What to do with a time Daive could not keep, as the field offers it. */
export const LATE_CHOICES = ["within60", "within720", "within1440", "always", "skip"] as const
export type LateChoice = (typeof LATE_CHOICES)[number]

const LATE_POLICIES: Readonly<Record<LateChoice, LatePolicy>> = {
  within60: { run: "once", within: 60 },
  within720: { run: "once", within: 720 },
  within1440: { run: "once", within: 1440 },
  always: { run: "once", within: null },
  skip: { run: "skip", within: null },
}

/** The policy of a choice. */
export const latePolicyOf = (choice: LateChoice): LatePolicy => LATE_POLICIES[choice]

/** The choice of a policy; `null` for one the field does not offer (a plugin's own `within`). */
export const lateChoiceOf = (policy: LatePolicy): LateChoice | null => {
  if (policy.run === "skip") return "skip"
  return (
    LATE_CHOICES.find(
      (choice) =>
        LATE_POLICIES[choice].run === "once" && LATE_POLICIES[choice].within === policy.within,
    ) ?? null
  )
}

/** What the sentence at the head of `WhenField` says: nothing yet, a moment, or none it can read. */
export type SentenceRead =
  | { readonly _tag: "Empty" }
  | { readonly _tag: "Unread" }
  | { readonly _tag: "Read"; readonly when: When; readonly assumedTime: boolean }

/** The moment a typed sentence sets ("every weekday at 9"), read by `whenWordsOf` in `zone`. */
export const sentenceRead = (text: string, now: number, zone: string): SentenceRead => {
  if (text.trim() === "") return { _tag: "Empty" }
  const words = whenWordsOf(text, now, zone)
  return words === null
    ? { _tag: "Unread" }
    : { _tag: "Read", when: words.when, assumedTime: words.assumedTime }
}

/** The zone the browser is in: where the field's preview reads its wall times. */
export const browserZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone
