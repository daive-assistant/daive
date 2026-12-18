/**
 * The calendar of a `When`, pure: the next time, the times in a span, how many on a day, and why
 * one cannot be kept. The server's clock and the web's preview read the same functions, always
 * with the time zone they are given, never the process's own.
 *
 * - `Days`, `Monthly` and `Cron` are cron expressions, read by Effect's `Cron` in the zone (a
 *   repeated hour rings once, the first; an hour the change to summer time skips rings once, just
 *   after the gap). `Monthly { day: "last" }` is `m h 28-31 * *`, kept on the last day of a month.
 * - `Every` is wall times of each local day: one that does not exist that day is left out.
 */
import { Cron, DateTime, Option, Result } from "effect"
import type { Text } from "../values/Text.ts"
import { ClockMessages } from "./messages.ts"
import { type TimeOfDay, WEEKDAYS, type Weekday, type When } from "./When.ts"

/** How many times of a span `duesOf` counts at most for a cron expression. */
export const CRON_COUNT_LIMIT = 10_000

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/** A cron expression's weekday numbers: Sunday is 0. */
const CRON_DAY: Readonly<Record<Weekday, number>> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
}

const minutesOf = (time: TimeOfDay): number =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

const hourMinute = (time: TimeOfDay): { readonly h: number; readonly m: number } => ({
  h: Number(time.slice(0, 2)),
  m: Number(time.slice(3, 5)),
})

const isZone = (zone: string): boolean => Option.isSome(DateTime.zoneMakeNamed(zone))

// --- Cron-based kinds -------------------------------------------------------------------------

interface Source {
  readonly cron: Cron.Cron
  /** Keeps only the last day of a month (`Monthly { day: "last" }`). */
  readonly lastDay: boolean
}

type Sources =
  | { readonly _tag: "Sources"; readonly sources: ReadonlyArray<Source> }
  | { readonly _tag: "Unreadable"; readonly issue: Text }

const fieldCount = (expression: string): number =>
  expression.trim() === "" ? 0 : expression.trim().split(/\s+/).length

/** The cron expressions a `When` stands for, or why they cannot be read. `Once` and `Every` have none. */
const expressionsOf = (when: When): ReadonlyArray<{ expression: string; lastDay: boolean }> => {
  switch (when._tag) {
    case "Days": {
      const days = [...new Set(when.days.map((day) => CRON_DAY[day]))]
        .sort((a, b) => a - b)
        .join(",")
      return [...new Set(when.at)].map((at) => {
        const { h, m } = hourMinute(at)
        return { expression: `${m} ${h} * * ${days}`, lastDay: false }
      })
    }
    case "Monthly": {
      const { h, m } = hourMinute(when.at)
      return when.day === "last"
        ? [{ expression: `${m} ${h} 28-31 * *`, lastDay: true }]
        : [{ expression: `${m} ${h} ${when.day} * *`, lastDay: false }]
    }
    case "Cron":
      return [{ expression: when.expression, lastDay: false }]
    default:
      return []
  }
}

const sourcesOf = (when: When, zone: string): Sources => {
  const sources: Array<Source> = []
  for (const { expression, lastDay } of expressionsOf(when)) {
    // Six fields would be read as seconds first.
    if (fieldCount(expression) !== 5)
      return { _tag: "Unreadable", issue: ClockMessages.text("issue.cronFields") }
    const parsed = Cron.parse(expression, zone)
    if (Result.isFailure(parsed))
      return {
        _tag: "Unreadable",
        issue: isZone(zone)
          ? ClockMessages.text("issue.cronUnreadable", { expression })
          : ClockMessages.text("issue.zone", { zone }),
      }
    sources.push({ cron: parsed.success, lastDay })
  }
  return { _tag: "Sources", sources }
}

/** Whether the local day after `at` is the 1st of a month. */
const isLastDayOfMonth = (at: number, zone: string): boolean => localDayOf(at, zone, 1).day === 1

/** The first time of a source strictly after `after`; `null` when there is none (`Cron.next` throws then). */
const sourceNext = (source: Source, after: number, zone: string): number | null => {
  let from = after
  for (let i = 0; i < 64; i++) {
    let at: number
    try {
      at = Cron.next(source.cron, from).getTime()
    } catch {
      return null
    }
    if (!source.lastDay || isLastDayOfMonth(at, zone)) return at
    from = at
  }
  return null
}

/** The last time of a source at or before `at`; `null` when there is none. */
const sourcePrev = (source: Source, at: number, zone: string): number | null => {
  let to = at + 1
  for (let i = 0; i < 64; i++) {
    let found: number
    try {
      // `Cron.prev` is strict: one past `at` finds a time that falls on it.
      found = Cron.prev(source.cron, to).getTime()
    } catch {
      return null
    }
    if (!source.lastDay || isLastDayOfMonth(found, zone)) return found
    to = found
  }
  return null
}

const sourcesNext = (
  sources: ReadonlyArray<Source>,
  after: number,
  zone: string,
): number | null => {
  let best: number | null = null
  for (const source of sources) {
    const at = sourceNext(source, after, zone)
    if (at !== null && (best === null || at < best)) best = at
  }
  return best
}

// --- Every: wall times of each local day ------------------------------------------------------

interface LocalDay {
  readonly year: number
  readonly month: number
  readonly day: number
  readonly weekday: Weekday
}

/** The local day `offset` days after the day of `at` in the zone. */
const localDayOf = (at: number, zone: string, offset = 0): LocalDay => {
  const parts = DateTime.toParts(DateTime.makeZonedUnsafe(at, { timeZone: zone }))
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + offset))
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    weekday: WEEKDAYS[(date.getUTCDay() + 6) % 7] as Weekday,
  }
}

/** The instant of a wall time of a local day; `null` when that day has no such time (the gap of summer time). */
const wallInstant = (day: LocalDay, minutes: number, zone: string): number | null => {
  const hour = Math.floor(minutes / 60)
  const minute = minutes % 60
  const zoned = DateTime.makeZoned(
    { year: day.year, month: day.month, day: day.day, hour, minute },
    { timeZone: zone, adjustForTimeZone: true, disambiguation: "earlier" },
  )
  if (Option.isNone(zoned)) return null
  const parts = DateTime.toParts(zoned.value)
  // Read again, a time of the gap does not give the same wall time.
  if (parts.day !== day.day || parts.hour !== hour || parts.minute !== minute) return null
  return DateTime.toEpochMillis(zoned.value)
}

/** The wall minutes of a day an `Every` runs at: start, start + minutes, …, up to the end included. */
const everySlots = (when: Extract<When, { _tag: "Every" }>) => {
  const start = when.between === undefined ? 0 : minutesOf(when.between[0])
  const end = when.between === undefined ? 1439 : minutesOf(when.between[1])
  const count = end < start ? 0 : Math.floor((end - start) / when.minutes) + 1
  return { start, count, step: when.minutes }
}

const runsOn = (when: Extract<When, { _tag: "Every" }>, day: LocalDay): boolean =>
  when.days === undefined || when.days.includes(day.weekday)

/** The instants of one local day, in order (a day of the clock change has fewer). */
const everyDay = (
  when: Extract<When, { _tag: "Every" }>,
  day: LocalDay,
  zone: string,
): ReadonlyArray<number> => {
  if (!runsOn(when, day)) return []
  const { start, count, step } = everySlots(when)
  const times: Array<number> = []
  for (let k = 0; k < count; k++) {
    const at = wallInstant(day, start + k * step, zone)
    if (at !== null && (times.length === 0 || at > (times[times.length - 1] as number)))
      times.push(at)
  }
  return times
}

/**
 * The first and last instants of a day's times when the day has no clock change between them:
 * its times are then `first + k·step`, by arithmetic. `null` on a day of the clock change.
 */
const regularDay = (
  when: Extract<When, { _tag: "Every" }>,
  day: LocalDay,
  zone: string,
): { readonly first: number; readonly count: number; readonly stepMs: number } | null => {
  const { start, count, step } = everySlots(when)
  const first = wallInstant(day, start, zone)
  const last = wallInstant(day, start + (count - 1) * step, zone)
  const stepMs = step * MINUTE
  return first !== null && last !== null && last - first === (count - 1) * stepMs
    ? { first, count, stepMs }
    : null
}

/**
 * How many times of one local day fall in ]from, to], and the latest: by arithmetic when the day
 * has no clock change between its first and last time, else one by one.
 */
const everyDayIn = (
  when: Extract<When, { _tag: "Every" }>,
  day: LocalDay,
  from: number,
  to: number,
  zone: string,
): { readonly latest: number | null; readonly count: number } => {
  if (!runsOn(when, day) || everySlots(when).count === 0) return { latest: null, count: 0 }
  const regular = regularDay(when, day, zone)
  if (regular !== null) {
    const { first, count, stepMs } = regular
    // first + k·step for k in [0, count): those in ]from, to].
    const low = Math.max(0, Math.floor((from - first) / stepMs) + 1)
    const high = Math.min(count - 1, Math.floor((to - first) / stepMs))
    return high < low
      ? { latest: null, count: 0 }
      : { latest: first + high * stepMs, count: high - low + 1 }
  }
  let latest: number | null = null
  let n = 0
  for (const at of everyDay(when, day, zone))
    if (at > from && at <= to) {
      latest = at
      n++
    }
  return { latest, count: n }
}

/** The first time of one local day strictly after `after`, or `null`. */
const everyDayNext = (
  when: Extract<When, { _tag: "Every" }>,
  day: LocalDay,
  after: number,
  zone: string,
): number | null => {
  if (!runsOn(when, day)) return null
  const regular = regularDay(when, day, zone)
  if (regular !== null) {
    const k = Math.max(0, Math.floor((after - regular.first) / regular.stepMs) + 1)
    return k < regular.count ? regular.first + k * regular.stepMs : null
  }
  return everyDay(when, day, zone).find((at) => at > after) ?? null
}

// A day of wall clock may start a little before or after the instant's day: one day of margin.
const everyNext = (
  when: Extract<When, { _tag: "Every" }>,
  after: number,
  zone: string,
): number | null => {
  if (everySlots(when).count === 0) return null
  for (let offset = -1; offset <= 8; offset++) {
    const at = everyDayNext(when, localDayOf(after, zone, offset), after, zone)
    if (at !== null) return at
  }
  return null
}

const everyDues = (
  when: Extract<When, { _tag: "Every" }>,
  from: number,
  to: number,
  zone: string,
): { readonly latest: number | null; readonly count: number } => {
  let latest: number | null = null
  let count = 0
  const days = Math.ceil((to - from) / DAY) + 2
  for (let offset = -1; offset <= days; offset++) {
    const day = everyDayIn(when, localDayOf(from, zone, offset), from, to, zone)
    count += day.count
    if (day.latest !== null && (latest === null || day.latest > latest)) latest = day.latest
  }
  return { latest, count }
}

// --- The calendar -----------------------------------------------------------------------------

/** The first time strictly after `after`; `null` when there is none. */
export const nextOf = (when: When, after: number, zone: string): number | null => {
  if (!isZone(zone)) return null
  switch (when._tag) {
    case "Once":
      return when.at > after ? when.at : null
    case "Every":
      return everyNext(when, after, zone)
    default: {
      const sources = sourcesOf(when, zone)
      return sources._tag === "Sources" ? sourcesNext(sources.sources, after, zone) : null
    }
  }
}

/** The times in ]from, to]: the latest, and how many (`Cron` counted up to CRON_COUNT_LIMIT = 10_000). */
export const duesOf = (
  when: When,
  from: number,
  to: number,
  zone: string,
): { readonly latest: number | null; readonly count: number; readonly capped: boolean } => {
  const none = { latest: null, count: 0, capped: false }
  if (to <= from || !isZone(zone)) return none
  switch (when._tag) {
    case "Once":
      return when.at > from && when.at <= to ? { latest: when.at, count: 1, capped: false } : none
    case "Every":
      return { ...everyDues(when, from, to, zone), capped: false }
    default: {
      const read = sourcesOf(when, zone)
      if (read._tag === "Unreadable") return none
      let latest: number | null = null
      for (const source of read.sources) {
        const at = sourcePrev(source, to, zone)
        if (at !== null && at > from && (latest === null || at > latest)) latest = at
      }
      if (latest === null) return none
      let count = 0
      let at = from
      for (;;) {
        const next = sourcesNext(read.sources, at, zone)
        if (next === null || next > to) return { latest, count, capped: false }
        if (count === CRON_COUNT_LIMIT) return { latest, count, capped: true }
        count++
        at = next
      }
    }
  }
}

/** The next `n` times after `from`, fewer when it ends. */
export const upcoming = (
  when: When,
  from: number,
  n: number,
  zone: string,
): ReadonlyArray<number> => {
  const times: Array<number> = []
  let at = from
  while (times.length < n) {
    const next = nextOf(when, at, zone)
    if (next === null) break
    times.push(next)
    at = next
  }
  return times
}

/** How many times on a full day it runs (a day it runs, for a `Cron`). */
export const perDayOf = (when: When, zone: string): number => {
  switch (when._tag) {
    case "Once":
    case "Monthly":
      return 1
    case "Every":
      return everySlots(when).count
    case "Days":
      return new Set(when.at).size
    case "Cron": {
      // The day of its first time after a fixed Monday: the count does not depend on the clock.
      const first = nextOf(when, Date.UTC(2026, 0, 5), zone)
      if (first === null) return 0
      const day = localDayOf(first, zone)
      const start = wallInstant(day, 0, zone) ?? first - 1
      const end = wallInstant(localDayOf(first, zone, 1), 0, zone) ?? start + DAY
      return duesOf(when, start - 1, end - 1, zone).count
    }
  }
}

/** Why `when` cannot be kept, or `null`. */
export const whenIssue = (when: When, zone: string, now: number): Text | null => {
  if (!isZone(zone)) return ClockMessages.text("issue.zone", { zone })
  switch (when._tag) {
    case "Once":
      return when.at <= now ? ClockMessages.text("issue.past") : null
    case "Every":
      return when.between !== undefined && minutesOf(when.between[1]) <= minutesOf(when.between[0])
        ? ClockMessages.text("issue.between")
        : null
    default: {
      const read = sourcesOf(when, zone)
      if (read._tag === "Unreadable") return read.issue
      return sourcesNext(read.sources, now, zone) === null
        ? ClockMessages.text("issue.never")
        : null
    }
  }
}
