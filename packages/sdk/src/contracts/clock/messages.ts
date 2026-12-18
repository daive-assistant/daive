import { defineMessages, type Formatters } from "../../i18n/index.ts"

/** The names of the days a `When` gives as codes (`"mon,wed"`), Monday first. */
const DAY_NAMES: Readonly<Record<string, string>> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
}
const WEEKDAYS = "mon,tue,wed,thu,fri"
const WEEKEND = "sat,sun"
const EVERY_DAY = "mon,tue,wed,thu,fri,sat,sun"

const listOf = (codes: string): ReadonlyArray<string> => (codes === "" ? [] : codes.split(","))

/** "every day", "every weekday", "on weekends", "on Monday and Friday"; `days` is in week order. */
const daysPhrase = (days: string, f: Formatters): string => {
  if (days === "" || days === EVERY_DAY) return "every day"
  if (days === WEEKDAYS) return "every weekday"
  if (days === WEEKEND) return "on weekends"
  return `on ${f.list(listOf(days).map((day) => DAY_NAMES[day] ?? day))}`
}

const ordinal = (n: number): string => {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  switch (n % 10) {
    case 1:
      return `${n}st`
    case 2:
      return `${n}nd`
    case 3:
      return `${n}rd`
    default:
      return `${n}th`
  }
}

/** "40 minutes", "14 hours", "3 days": how late, coarsely. */
const lateness = (minutes: number, f: Formatters): string => {
  if (minutes < 60) return f.plural(minutes, { one: "1 minute", other: `${minutes} minutes` })
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return f.plural(hours, { one: "1 hour", other: `${hours} hours` })
  const days = Math.floor(hours / 24)
  return `${days} days`
}

const missedAt = (p: { why: string; at: number }, f: Formatters): string =>
  p.why === "asleep"
    ? `Your machine was asleep at ${f.time(p.at)}`
    : `Daive was off at ${f.time(p.at)}`

/**
 * What the clock says, namespace `core.clock`: a `When` in a sentence, why one cannot be kept, how
 * often it runs, and why a time ran late or not at all. Days and times come as codes (`"mon,fri"`,
 * `"09:00,17:30"`): wall times are said as written, the same wherever the machine is.
 */
export const ClockMessages = defineMessages("core.clock", {
  en: {
    "issue.zone": (p: { zone: string }) => `Daive does not know the time zone ${p.zone}.`,
    "issue.past": "This time has already passed.",
    "issue.between": "The end must be after the start.",
    "issue.never": "This never happens: no date has it.",
    "issue.cronFields": "Cron needs 5 fields: minute hour day month weekday.",
    "issue.cronUnreadable": (p: { expression: string }) =>
      `I can’t read “${p.expression}” as a cron expression.`,
    "when.once": (p: { at: number }, f: Formatters) => `Once, on ${f.dateTime(p.at)}`,
    /** `from` and `to` are empty for the whole day; `days` holds the codes of the days. */
    "when.every": (
      p: { minutes: number; from: string; to: string; days: string },
      f: Formatters,
    ) => {
      const every =
        p.minutes % 60 === 0
          ? f.plural(p.minutes / 60, { one: "Every hour", other: `Every ${p.minutes / 60} hours` })
          : f.plural(p.minutes, { one: "Every minute", other: `Every ${p.minutes} minutes` })
      const between = p.from === "" ? "" : ` from ${p.from} to ${p.to}`
      const days = p.days === "" || p.days === EVERY_DAY ? "" : `, ${daysPhrase(p.days, f)}`
      return `${every}${between}${days}`
    },
    "when.days": (p: { days: string; at: string }, f: Formatters) => {
      const days = daysPhrase(p.days, f)
      return `${days.charAt(0).toUpperCase()}${days.slice(1)} at ${f.list(listOf(p.at))}`
    },
    "when.monthly": (p: { day: number; at: string }) =>
      `Every month on the ${ordinal(p.day)} at ${p.at}`,
    "when.monthlyLast": (p: { at: string }) => `Every month on its last day at ${p.at}`,
    "when.cron": (p: { expression: string }) => `On the cron schedule ${p.expression}`,
    /** How often a schedule runs on a day it runs. */
    perDay: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "Once a day", other: `${f.number(p.count)} times a day` }),
    /** The times one ring stands for; `capped` when there were more than were counted. */
    missed: (p: { count: number }, f: Formatters) => `${f.number(p.count)} missed`,
    "missed.capped": (p: { count: number }, f: Formatters) => `${f.number(p.count)}+ missed`,
    /** `why` is `off` or `asleep`; `at` the time that was due. */
    "late.ran": (p: { why: string; at: number; minutes: number }, f: Formatters) =>
      `${missedAt(p, f)}. Ran ${lateness(p.minutes, f)} late`,
    "late.tooLate": (p: { why: string; at: number; minutes: number }, f: Formatters) =>
      `${missedAt(p, f)}, ${lateness(p.minutes, f)} ago: too late to run`,
  },
})
