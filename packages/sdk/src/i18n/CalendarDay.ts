/**
 * Calendar days, `YYYY-MM-DD`, with no time: a deadline, a day of reminders. A day is read in one
 * IANA time zone (the runtime's own by default), the same on the server and in the page, so that
 * "today" is the same day for both.
 */

const DAY = 24 * 60 * 60 * 1000
const SHAPE = /^(\d{4})-(\d{2})-(\d{2})$/

/** The parts of `day`, or `null` when it is not a day of the calendar (`2026-02-30`). */
const partsOf = (day: string): readonly [number, number, number] | null => {
  const match = SHAPE.exec(day)
  if (match === null) return null
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const back = new Date(Date.UTC(year, month - 1, date))
  return back.getUTCFullYear() === year &&
    back.getUTCMonth() === month - 1 &&
    back.getUTCDate() === date
    ? [year, month, date]
    : null
}

/** Whether `text` is a day of the calendar, `YYYY-MM-DD`. */
export const isCalendarDay = (text: string): boolean => partsOf(text) !== null

const pad = (n: number, width = 2) => String(n).padStart(width, "0")

/** The day of a count of days since 1970-01-01. */
const dayOfIndex = (index: number): string => {
  const at = new Date(index * DAY)
  return `${pad(at.getUTCFullYear(), 4)}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`
}

/** The count of days from 1970-01-01 to `day`; `NaN` when it is not a day. */
export const dayIndexOf = (day: string): number => {
  const parts = partsOf(day)
  return parts === null ? Number.NaN : Math.round(Date.UTC(parts[0], parts[1] - 1, parts[2]) / DAY)
}

/** `day` moved by `days` (negative: back). */
export const addDays = (day: string, days: number): string => dayOfIndex(dayIndexOf(day) + days)

/** How many days from `from` to `to`: 1 from today to tomorrow, -1 to yesterday. */
export const daysBetween = (from: string, to: string): number => dayIndexOf(to) - dayIndexOf(from)

const calendars = new Map<string, Intl.DateTimeFormat>()

/** Year, month, day, hour and minute of a moment on the wall clock of `timeZone`. */
const wallClockOf = (at: number, timeZone: string | undefined) => {
  const key = timeZone ?? ""
  let format = calendars.get(key)
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-US", {
      ...(timeZone === undefined ? {} : { timeZone }),
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    })
    calendars.set(key, format)
  }
  const parts = format.formatToParts(at)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((one) => one.type === type)?.value ?? 0)
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    // Some runtimes write midnight as 24 even in h23.
    hour: part("hour") % 24,
    minute: part("minute"),
  }
}

/** The calendar day of the moment `at` (epoch ms) in `timeZone`. */
export const calendarDayOf = (at: number, timeZone?: string): string => {
  const wall = wallClockOf(at, timeZone)
  return `${pad(wall.year, 4)}-${pad(wall.month)}-${pad(wall.day)}`
}

/** The hour (0 to 23) of the moment `at` on the wall clock of `timeZone`. */
export const hourOf = (at: number, timeZone?: string): number => wallClockOf(at, timeZone).hour

/** The first moment (epoch ms) of `day` in `timeZone`: its midnight, or the hour after a gap. */
export const startOfDay = (day: string, timeZone?: string): number => {
  const parts = partsOf(day)
  if (parts === null) return Number.NaN
  const utc = Date.UTC(parts[0], parts[1] - 1, parts[2])
  // The zone's offset at a moment: its wall clock read as UTC, minus the moment.
  const offsetAt = (at: number) => {
    const wall = wallClockOf(at, timeZone)
    return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute) - at
  }
  const guess = utc - offsetAt(utc)
  const corrected = utc - offsetAt(guess)
  // A day that starts in a gap (a change of hour at midnight) starts at the first hour it has.
  return calendarDayOf(corrected, timeZone) === day ? corrected : guess
}
