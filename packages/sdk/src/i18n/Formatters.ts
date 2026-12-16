import { calendarDayOf, daysBetween, isCalendarDay, startOfDay } from "./CalendarDay.ts"
import { type Language, LOCALES } from "./Language.ts"

/**
 * Numbers, dates, durations and lists in the reader's language, over `Intl`. A message function
 * receives them as its second argument; components get them with `useFormatters()`.
 */
export interface Formatters {
  readonly language: Language
  /** The BCP 47 locale `Intl` formats with: `en-US`. */
  readonly locale: string
  readonly number: (n: number, options?: Intl.NumberFormatOptions) => string
  /** A ratio as a whole percentage: 0.42 gives "42%". */
  readonly percent: (ratio: number) => string
  /** An amount in US dollars, two decimals: "$0.42". */
  readonly usd: (amount: number) => string
  /** A size in bytes, in powers of 1000: "5.2 kB". */
  readonly bytes: (n: number) => string
  /** A memory's size, as macOS counts it (by 1024): 24 GiB of RAM is "24 GB", not "26 GB". */
  readonly memory: (n: number) => string
  /**
   * A moment from now, both in ms since the epoch: "just now", "3 minutes ago", "yesterday at 2:02 PM",
   * "3 days ago", then the date after 7 days.
   */
  readonly relativeTime: (at: number, now: number) => string
  /**
   * How far a day is, coarsely, beside its date: "in 3 days", "in 3 months", "2 years ago". Under a day, as `relativeTime`.
   */
  readonly distance: (at: number, now: number) => string
  /** A duration in ms: "2s", "1m 12s", "3h 5m". */
  readonly duration: (ms: number) => string
  /** A day: "Dec 11" in the year of `now` (default: the clock's), "Dec 11, 2025" otherwise. */
  readonly date: (at: number, now?: number) => string
  /**
   * A calendar day (`YYYY-MM-DD`, a deadline) from the day of `now` in the time zone: "today",
   * "tomorrow", "yesterday", "in 3 days", "2 days ago" within a week, then its date. Empty
   * when `day` is not one.
   */
  readonly day: (day: string, now: number) => string
  /** A full date and time, for a tooltip: "Dec 11, 2025, 2:02 PM". */
  readonly dateTime: (at: number) => string
  /**
   * A day in words with its weekday, in the time zone, for a page's head: "Monday, December 14".
   */
  readonly longDate: (at: number) => string
  /**
   * The start of a time bucket of a chart, short, read in UTC (the buckets' own clock): "Dec 7"
   * for a day or a week, "Dec 2026" for a month, "Dec 7, 02:00 PM" for an hour.
   */
  readonly bucket: (at: number, size: "hour" | "day" | "week" | "month") => string
  /** A time of day: "2:02 PM". */
  readonly time: (at: number) => string
  /** A time of day to the second, for what moves within a minute: "2:02:37 PM". */
  readonly clock: (at: number) => string
  /** "a, b, and c"; a disjunction gives "a, b, or c". */
  readonly list: (items: ReadonlyArray<string>, type?: "conjunction" | "disjunction") => string
  /**
   * The form for a count, by the language's rules: in English only 1 takes `one`. `zero`, when
   * given, is used for 0.
   */
  readonly plural: (
    n: number,
    forms: { readonly one: string; readonly other: string; readonly zero?: string },
  ) => string
}

export interface FormattersOptions {
  /** The IANA time zone of dates and times; the runtime's own by default. */
  readonly timeZone?: string
}

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** A mean month and year of the Gregorian calendar: enough for "in 3 months". */
const YEAR = 365.2425 * DAY
const MONTH = YEAR / 12

/** What `Intl` has no word for, in each language. */
const WORDS: {
  readonly [L in Language]: {
    readonly justNow: string
    readonly yesterdayAt: (time: string) => string
    readonly lessThan: (value: string) => string
    readonly duration: (parts: DurationParts) => string
  }
} = {
  en: {
    justNow: "just now",
    yesterdayAt: (time) => `yesterday at ${time}`,
    lessThan: (value) => `<${value}`,
    duration: ({ days, hours, minutes, seconds }) => {
      if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`
      if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
      if (minutes > 0) return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
      return `${seconds}s`
    },
  },
}

interface DurationParts {
  readonly days: number
  readonly hours: number
  readonly minutes: number
  readonly seconds: number
}

const BYTE_UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const

/** One `Formatters` per language with the runtime's time zone, built on first use. */
const shared = new Map<Language, Formatters>()

/** The formatters of a language. Without options they are built once and shared. */
export const formatters = (language: Language, options?: FormattersOptions): Formatters => {
  if (options !== undefined) return make(language, options)
  const known = shared.get(language)
  if (known !== undefined) return known
  const made = make(language, {})
  shared.set(language, made)
  return made
}

const make = (language: Language, options: FormattersOptions): Formatters => {
  const locale = LOCALES[language]
  const words = WORDS[language]
  const zone: { timeZone?: string } =
    options.timeZone === undefined ? {} : { timeZone: options.timeZone }

  const numberFormats = new Map<string, Intl.NumberFormat>()
  const numberFormat = (opts: Intl.NumberFormatOptions = {}) => {
    const key = JSON.stringify(opts)
    let made = numberFormats.get(key)
    if (made === undefined) {
      made = new Intl.NumberFormat(locale, opts)
      numberFormats.set(key, made)
    }
    return made
  }

  const dayMonth = new Intl.DateTimeFormat(locale, { ...zone, day: "numeric", month: "short" })
  const dayMonthYear = new Intl.DateTimeFormat(locale, {
    ...zone,
    day: "numeric",
    month: "short",
    year: "numeric",
  })
  const dateTimeFormat = new Intl.DateTimeFormat(locale, {
    ...zone,
    dateStyle: "medium",
    timeStyle: "short",
  })
  const timeFormat = new Intl.DateTimeFormat(locale, { ...zone, timeStyle: "short" })
  const clockFormat = new Intl.DateTimeFormat(locale, { ...zone, timeStyle: "medium" })
  const longDateFormat = new Intl.DateTimeFormat(locale, {
    ...zone,
    weekday: "long",
    day: "numeric",
    month: "long",
  })
  const bucketFormats = {
    hour: new Intl.DateTimeFormat(locale, {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }),
    day: new Intl.DateTimeFormat(locale, { timeZone: "UTC", day: "numeric", month: "short" }),
    month: new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "short", year: "numeric" }),
  }
  const calendar = new Intl.DateTimeFormat("en-US", {
    ...zone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  })
  const relativeLong = new Intl.RelativeTimeFormat(locale, {
    numeric: "always",
    style: "long",
  })
  const pluralRules = new Intl.PluralRules(locale)
  const listFormats = {
    conjunction: new Intl.ListFormat(locale, { type: "conjunction" }),
    disjunction: new Intl.ListFormat(locale, { type: "disjunction" }),
  }

  /** The calendar day of a moment in the time zone, as a count of days. */
  const dayNumber = (at: number) => {
    const parts = calendar.formatToParts(at)
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((p) => p.type === type)?.value ?? 0)
    return Math.round(Date.UTC(part("year"), part("month") - 1, part("day")) / DAY)
  }
  const yearOf = (at: number) =>
    Number(calendar.formatToParts(at).find((p) => p.type === "year")?.value ?? 0)

  // A moment that is not one (NaN, Infinity) renders empty rather than throwing in a render.
  const time = (at: number) => (Number.isFinite(at) ? timeFormat.format(at) : "")
  const clock = (at: number) => (Number.isFinite(at) ? clockFormat.format(at) : "")
  const date = (at: number, now: number = Date.now()) => {
    if (!Number.isFinite(at)) return ""
    const sameYear = Number.isFinite(now) && yearOf(at) === yearOf(now)
    return (sameYear ? dayMonth : dayMonthYear).format(at)
  }

  const relativeTime = (at: number, now: number) => {
    if (!Number.isFinite(at) || !Number.isFinite(now)) return ""
    const elapsed = now - at
    const span = Math.abs(elapsed)
    if (span < MINUTE) return words.justNow
    const sign = elapsed > 0 ? -1 : 1
    if (span < HOUR) return relativeLong.format(sign * Math.floor(span / MINUTE), "minute")
    if (elapsed > 0) {
      const days = dayNumber(now) - dayNumber(at)
      if (days <= 0) return relativeLong.format(-Math.floor(span / HOUR), "hour")
      if (days === 1) return words.yesterdayAt(time(at))
      if (days < 7) return relativeLong.format(-days, "day")
      return date(at, now)
    }
    if (span < DAY) return relativeLong.format(Math.floor(span / HOUR), "hour")
    if (span < 7 * DAY) return relativeLong.format(Math.floor(span / DAY), "day")
    return date(at, now)
  }

  const distance = (at: number, now: number) => {
    if (!Number.isFinite(at) || !Number.isFinite(now)) return ""
    const span = Math.abs(at - now)
    if (span < DAY) return relativeTime(at, now)
    const sign = at > now ? 1 : -1
    const days = Math.round(span / DAY)
    if (days < 30) return relativeLong.format(sign * days, "day")
    const months = Math.round(span / MONTH)
    if (months < 12) return relativeLong.format(sign * Math.max(1, months), "month")
    return relativeLong.format(sign * Math.round(span / YEAR), "year")
  }

  const duration = (ms: number) => {
    const safe = Number.isFinite(ms) && ms > 0 ? ms : 0
    if (safe < SECOND)
      return words.lessThan(words.duration({ days: 0, hours: 0, minutes: 0, seconds: 1 }))
    const total = Math.floor(safe / SECOND)
    return words.duration({
      days: Math.floor(total / 86400),
      hours: Math.floor((total % 86400) / 3600),
      minutes: Math.floor((total % 3600) / 60),
      seconds: total % 60,
    })
  }

  const sized = (n: number, base: number) => {
    let value = Math.max(0, n)
    let index = 0
    while (value >= base && index < BYTE_UNITS.length - 1) {
      value /= base
      index++
    }
    return numberFormat({
      style: "unit",
      unit: BYTE_UNITS[index] ?? "byte",
      unitDisplay: index === 0 ? "long" : "short",
      maximumFractionDigits: index === 0 || value >= 10 ? 0 : 1,
    }).format(value)
  }
  const bytes = (n: number) => sized(n, 1000)
  const memory = (n: number) => sized(n, 1024)

  // A calendar day is drawn from its own date, at noon UTC: no zone moves it to the day before.
  const calendarDate = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  })
  const calendarDateYear = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  })
  const relativeAuto = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "long" })
  const day = (iso: string, now: number) => {
    if (!isCalendarDay(iso) || !Number.isFinite(now)) return ""
    const today = calendarDayOf(now, options.timeZone)
    const days = daysBetween(today, iso)
    if (Math.abs(days) <= 1) return relativeAuto.format(days, "day")
    if (Math.abs(days) < 7) return relativeLong.format(days, "day")
    const noon = startOfDay(iso, "UTC") + 12 * HOUR
    return (iso.slice(0, 4) === today.slice(0, 4) ? calendarDate : calendarDateYear).format(noon)
  }

  const usdFormat = numberFormat({
    style: "currency",
    currency: "USD",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  const usd = (amount: number) =>
    amount > 0 && amount < 0.01 ? words.lessThan(usdFormat.format(0.01)) : usdFormat.format(amount)

  const made: Formatters = {
    language,
    locale,
    number: (n, opts) => numberFormat(opts).format(n),
    percent: (ratio) => numberFormat({ style: "percent", maximumFractionDigits: 0 }).format(ratio),
    usd,
    bytes,
    memory,
    relativeTime,
    distance,
    duration,
    date,
    day,
    dateTime: (at) => (Number.isFinite(at) ? dateTimeFormat.format(at) : ""),
    longDate: (at) => (Number.isFinite(at) ? longDateFormat.format(at) : ""),
    bucket: (at, size) =>
      Number.isFinite(at) ? bucketFormats[size === "week" ? "day" : size].format(at) : "",
    time,
    clock,
    list: (items, type = "conjunction") => listFormats[type].format(items),
    plural: (n, forms) => {
      if (n === 0 && forms.zero !== undefined) return forms.zero
      return pluralRules.select(n) === "one" ? forms.one : forms.other
    },
  }
  return made
}
