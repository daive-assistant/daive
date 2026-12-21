/**
 * A moment read from a sentence, pure: "every weekday at 8, summarize what merged" holds `Days`
 * Monday to Friday at 08:00, and where its words are. One reader for every place a person types a
 * moment (a schedule, the head field of `WhenField`, the composer's "Send when", Claude's tool): it
 * is in `contracts` because the server reads it too.
 *
 * The grammar, case-insensitive, anywhere in the line:
 *
 * - `Cron`: `cron 0 9 * * 1-5`, `on the cron schedule …`.
 * - `Monthly`: `every month on the 1st at 9`, `on the last day of the month at 18:00`.
 * - `Every`: `every 15 minutes`, `every 2 hours`, `hourly`, with `from 8 to 19`, `08:00 to 19:00`,
 *   `between 8:00 and 19:00` and its days (`on weekdays`, `every weekday`, `on Monday and Friday`).
 * - `Days`: `every day at 9`, `daily at 9 and 17:30`, `every morning` (09:00), `every evening`
 *   (18:00), `every weekday at 9`, `every monday and thursday at 14:00`, `on Monday at 9`,
 *   `mon, wed at 9am`, `on weekends at 10:00`.
 * - `Once`: `tomorrow at 14:00`, `tomorrow 9am`, `friday at 9` (one day name, bare), `in 2 hours`,
 *   `45m`, `3pm`, `on 24 dec at 10`, `Dec 18, 2026, 9:00 AM`.
 *
 * "at 8" is 08:00, "8pm" is 20:00; with no time said it is 09:00, and `assumedTime` says so. Every
 * English template of the catalog `core.clock` reads back: what `whenText` writes, this reads.
 */
import { DateTime, Option } from "effect"
import { type TimeOfDay, WEEKDAYS, type Weekday, type When } from "./When.ts"

export interface WhenWords {
  readonly when: When
  /** Where its words are in the text: the rest is what to do. */
  readonly spans: ReadonlyArray<readonly [from: number, to: number]>
  /** No time was said: 09:00 was taken. */
  readonly assumedTime: boolean
}

type Span = readonly [number, number]

interface Found<A> {
  readonly value: A
  readonly spans: ReadonlyArray<Span>
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY_MS = 24 * HOUR
const ASSUMED: TimeOfDay = "09:00"
const MORNING: TimeOfDay = "09:00"
const EVENING: TimeOfDay = "18:00"
const ALL_DAYS: readonly [Weekday, ...Array<Weekday>] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
]
const WORKDAYS: readonly [Weekday, ...Array<Weekday>] = ["mon", "tue", "wed", "thu", "fri"]
const WEEKEND: readonly [Weekday, ...Array<Weekday>] = ["sat", "sun"]

// --- Words ------------------------------------------------------------------------------------

const AMPM = String.raw`(?:am|pm|a\.m\.|p\.m\.)`
/** A time that says itself anywhere: with minutes or with am/pm, noon, midnight. */
const STRONG_TIME = String.raw`(?:\d{1,2}:\d{2}(?:\s?${AMPM}(?![a-z]))?|\d{1,2}\s?${AMPM}(?![a-z])|noon|midday|midnight)`
/** A time after `at`, `from`, `to`: a bare hour too. */
const TIME = String.raw`(?:${STRONG_TIME}|\d{1,2}(?![\d:]))`
const LIST_SEP = String.raw`(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*|\s*\/\s*)`
const DAY_NAME = `(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)`
const DAY = String.raw`\b${DAY_NAME}s?\b`
const DAY_LIST = `${DAY}(?:${LIST_SEP}${DAY})*`
const MONTH_NAME =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
const ORDINAL = "(?:st|nd|rd|th)"

const DAY_CODES: ReadonlyArray<readonly [string, Weekday]> = [
  ["mon", "mon"],
  ["tue", "tue"],
  ["wed", "wed"],
  ["thu", "thu"],
  ["fri", "fri"],
  ["sat", "sat"],
  ["sun", "sun"],
]

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

const dayOfName = (name: string): Weekday | null =>
  DAY_CODES.find(([prefix]) => name.startsWith(prefix))?.[1] ?? null

const inWeekOrder = (days: Iterable<Weekday>): readonly [Weekday, ...Array<Weekday>] | null => {
  const set = new Set(days)
  const [first, ...rest] = WEEKDAYS.filter((day) => set.has(day))
  return first === undefined ? null : [first, ...rest]
}

const two = (n: number): string => String(n).padStart(2, "0")

/** "8" is 08:00, "8pm" 20:00, "12am" 00:00, "17:30" itself; `null` for no time of a day. */
const timeOf = (word: string): TimeOfDay | null => {
  const w = word.trim()
  if (w === "noon" || w === "midday") return "12:00"
  if (w === "midnight") return "00:00"
  const m = /^(\d{1,2})(?::(\d{2}))?\s?(am|pm|a\.m\.|p\.m\.)?$/.exec(w)
  if (m === null) return null
  let hour = Number(m[1])
  const minute = m[2] === undefined ? 0 : Number(m[2])
  const half = m[3]?.charAt(0)
  if (minute > 59) return null
  if (half !== undefined) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (half === "p" ? 12 : 0)
  } else if (hour > 23) return null
  return `${two(hour)}:${two(minute)}`
}

/** Every match of `source` in `text`, as found and where. */
const matchesOf = (text: string, source: string): ReadonlyArray<RegExpExecArray> => [
  ...text.matchAll(new RegExp(source, "g")),
]

const spanOf = (m: RegExpExecArray): Span => [m.index, m.index + m[0].length]

const overlaps = (span: Span, used: ReadonlyArray<Span>): boolean =>
  used.some(([from, to]) => span[0] < to && from < span[1])

const firstFree = (text: string, source: string, used: ReadonlyArray<Span>) =>
  matchesOf(text, source).find((m) => !overlaps(spanOf(m), used)) ?? null

// --- Times of day -----------------------------------------------------------------------------

interface Times {
  readonly times: readonly [TimeOfDay, ...Array<TimeOfDay>]
  readonly spans: ReadonlyArray<Span>
  /** Only a bare hour after `at` ("at 8"): one followed by a word may be a count ("at 8 files"). */
  readonly weak: boolean
  /** Where the words end. */
  readonly end: number
}

/** The times of day said in the text, out of `used`: "at 9 and 17:30", "9am", "every morning". */
const timesIn = (text: string, used: ReadonlyArray<Span>): Times | null => {
  const list = firstFree(text, String.raw`\bat\s+${TIME}(?:${LIST_SEP}${TIME})*`, used)
  if (list !== null) {
    const words = list[0].replace(/^at\s+/, "")
    const times = matchesOf(words, TIME)
      .map((m) => timeOf(m[0]))
      .filter((time) => time !== null)
    const [first, ...rest] = times
    if (first !== undefined)
      return {
        times: [first, ...rest],
        spans: [spanOf(list)],
        weak: !new RegExp(`^${STRONG_TIME}$`).test(words.trim()) && times.length === 1,
        end: list.index + list[0].length,
      }
  }
  const strong = matchesOf(text, String.raw`(?<![\w:.])${STRONG_TIME}`).filter(
    (m) => !overlaps(spanOf(m), used),
  )
  const read = strong.flatMap((m) => {
    const time = timeOf(m[0])
    return time === null ? [] : [{ time, span: spanOf(m) }]
  })
  const [first, ...rest] = read
  if (first !== undefined)
    return {
      times: [first.time, ...rest.map((one) => one.time)],
      spans: read.map((one) => one.span),
      weak: false,
      end: first.span[1],
    }
  const part = firstFree(text, String.raw`\b(?:in\s+the\s+)?(morning|evening)s?\b`, used)
  if (part !== null)
    return {
      times: [part[1] === "morning" ? MORNING : EVENING],
      spans: [spanOf(part)],
      weak: false,
      end: part.index + part[0].length,
    }
  return null
}

// --- Days of the week -------------------------------------------------------------------------

/** The days named in a list: "monday and thursday", "mon, wed". */
const daysOfList = (words: string): ReadonlyArray<Weekday> =>
  matchesOf(words, DAY).flatMap((m) => {
    const day = dayOfName(m[0])
    return day === null ? [] : [day]
  })

/** The days a sentence says a moment happens on; `null` when it says none. */
const daysIn = (
  text: string,
  used: ReadonlyArray<Span>,
): Found<{
  readonly days: readonly [Weekday, ...Array<Weekday>]
  readonly time: TimeOfDay | null
}> | null => {
  const tries: ReadonlyArray<{
    readonly source: string
    readonly days: (m: RegExpExecArray) => ReadonlyArray<Weekday>
    readonly time?: (m: RegExpExecArray) => TimeOfDay | null
  }> = [
    {
      source: String.raw`\b(?:every|each)\s+(?:single\s+)?(?:day|morning|evening)\b|\bdaily\b`,
      days: () => ALL_DAYS,
      time: (m) => (m[0].endsWith("morning") ? MORNING : m[0].endsWith("evening") ? EVENING : null),
    },
    {
      source: String.raw`\b(?:(?:every|each|on)\s+)?(?:the\s+)?weekdays?\b`,
      days: (m) => (/\b(?:every|each|on)\b|weekdays/.test(m[0]) ? WORKDAYS : []),
    },
    {
      source: String.raw`\b(?:(?:every|each|on)\s+)?(?:the\s+)?weekends?\b`,
      days: (m) => (/\b(?:every|each|on)\b|weekends/.test(m[0]) ? WEEKEND : []),
    },
    {
      source: String.raw`\b(?:every|each|on)\s+${DAY_LIST}`,
      days: (m) => daysOfList(m[0].replace(/^\S+/, "")),
    },
    {
      // Bare: two days at least ("mon, wed"), or one said in the plural ("mondays").
      source: DAY_LIST,
      days: (m) => {
        const days = daysOfList(m[0])
        return days.length >= 2 || /days$/.test(m[0]) ? days : []
      },
    },
  ]
  for (const one of tries) {
    for (const m of matchesOf(text, one.source)) {
      if (overlaps(spanOf(m), used)) continue
      const days = inWeekOrder(one.days(m))
      if (days === null) continue
      // "every weekday morning": the part of the day goes with its days.
      const after = /^\s+(morning|evening)s?\b/.exec(text.slice(m.index + m[0].length))
      const span: Span = [m.index, m.index + m[0].length + (after?.[0].length ?? 0)]
      const time =
        after !== null ? (after[1] === "morning" ? MORNING : EVENING) : (one.time?.(m) ?? null)
      return { value: { days, time }, spans: [span] }
    }
  }
  return null
}

// --- The kinds --------------------------------------------------------------------------------

const cronOf = (text: string, original: string): WhenWords | null => {
  const field = String.raw`[0-9a-z*?#\/,\-]+`
  const m = new RegExp(
    String.raw`\b(?:on\s+the\s+)?cron(?:\s+(?:schedule|expression))?\s*:?\s+(${field})\s+(${field})\s+(${field})\s+(${field})\s+(${field})`,
  ).exec(text)
  if (m === null) return null
  // A comma after the fifth field ends the sentence's clause, not the expression.
  const trailing = /,+$/.exec(m[0])?.[0].length ?? 0
  const end = m.index + m[0].length - trailing
  const fields = original.slice(m.index, end).split(/\s+/).slice(-5)
  return {
    when: { _tag: "Cron", expression: fields.join(" ") },
    spans: [[m.index, end]],
    assumedTime: false,
  }
}

const monthlyOf = (text: string): WhenWords | null => {
  const month = firstFree(
    text,
    String.raw`\b(?:(?:every|each)\s+month|monthly|of\s+(?:the|every|each)\s+month)\b`,
    [],
  )
  if (month === null) return null
  const used: Array<Span> = [spanOf(month)]
  const last = firstFree(
    text,
    String.raw`\b(?:on\s+)?(?:the|its)\s+last\s+day(?:\s+of\s+(?:the|every|each)\s+month)?\b`,
    [],
  )
  let day: number | "last"
  if (last !== null) {
    day = "last"
    used.push(spanOf(last))
  } else {
    const nth = firstFree(
      text,
      String.raw`\b(?:on\s+)?the\s+(\d{1,2})${ORDINAL}?\b(?:\s+of\s+(?:the|every|each)\s+month\b)?`,
      [],
    )
    if (nth === null) return null
    day = Number(nth[1])
    if (day < 1 || day > 31) return null
    used.push(spanOf(nth))
  }
  const times = timesIn(text, used)
  return {
    when: { _tag: "Monthly", day, at: times?.times[0] ?? ASSUMED },
    spans: [...used, ...(times === null ? [] : times.spans.slice(0, 1))],
    assumedTime: times === null,
  }
}

const everyOf = (text: string): WhenWords | null => {
  const m =
    /\b(?:every|each)\s+(?:(\d{1,4})\s*(minutes?|mins?|m|hours?|hrs?|h)\b|(minute|hour|half\s+(?:an\s+)?hour|quarter\s+(?:of\s+an\s+)?hour)\b)|\bhourly\b/.exec(
      text,
    )
  if (m === null) return null
  const unit = m[2] ?? m[3] ?? "hour"
  const count = m[1] === undefined ? 1 : Number(m[1])
  const minutes = unit.startsWith("half")
    ? 30
    : unit.startsWith("quarter")
      ? 15
      : unit.startsWith("h")
        ? count * 60
        : count
  if (minutes < 1 || minutes > 1440) return null
  const used: Array<Span> = [spanOf(m)]
  const range =
    firstFree(
      text,
      String.raw`\b(?:from|between)\s+(${TIME})\s+(?:to|and|until|till|-)\s+(${TIME})`,
      used,
    ) ??
    firstFree(
      text,
      String.raw`(?<![\w:.])(${STRONG_TIME})\s*(?:to|until|-|–)\s*(${STRONG_TIME})`,
      used,
    )
  let between: readonly [TimeOfDay, TimeOfDay] | undefined
  if (range !== null) {
    const from = timeOf(range[1] ?? "")
    const to = timeOf(range[2] ?? "")
    if (from !== null && to !== null) {
      between = [from, to]
      used.push(spanOf(range))
    }
  }
  const days = daysIn(text, used)
  if (days !== null) used.push(...days.spans)
  const some =
    days !== null && days.value.days.length < WEEKDAYS.length ? days.value.days : undefined
  return {
    when: {
      _tag: "Every",
      minutes,
      ...(between === undefined ? {} : { between }),
      ...(some === undefined ? {} : { days: some }),
    },
    spans: used,
    assumedTime: false,
  }
}

const daysOf = (text: string): WhenWords | null => {
  const days = daysIn(text, [])
  if (days === null) return null
  const times = timesIn(text, days.spans)
  const at = times?.times ?? (days.value.time === null ? null : [days.value.time])
  const [first, ...rest] = [...new Set(at ?? [ASSUMED])].toSorted()
  return {
    when: { _tag: "Days", days: days.value.days, at: [first ?? ASSUMED, ...rest] },
    spans: [...days.spans, ...(times?.spans ?? [])],
    assumedTime: at === null,
  }
}

// --- Once -------------------------------------------------------------------------------------

interface LocalDate {
  readonly year: number
  readonly month: number
  readonly day: number
}

const isZone = (zone: string): boolean => Option.isSome(DateTime.zoneMakeNamed(zone))

const todayOf = (now: number, zone: string): LocalDate & { readonly weekday: Weekday } => {
  const parts = DateTime.toParts(DateTime.makeZonedUnsafe(now, { timeZone: zone }))
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    weekday: WEEKDAYS[(parts.weekDay + 6) % 7] as Weekday,
  }
}

const plusDays = (date: LocalDate, days: number): LocalDate => {
  const moved = new Date(Date.UTC(date.year, date.month - 1, date.day + days))
  return { year: moved.getUTCFullYear(), month: moved.getUTCMonth() + 1, day: moved.getUTCDate() }
}

/** The instant of a wall time of a local day in the zone; `null` for a date that does not exist. */
const instantOf = (date: LocalDate, time: TimeOfDay, zone: string): number | null => {
  const check = new Date(Date.UTC(date.year, date.month - 1, date.day))
  if (check.getUTCMonth() !== date.month - 1 || check.getUTCDate() !== date.day) return null
  const zoned = DateTime.makeZoned(
    {
      year: date.year,
      month: date.month,
      day: date.day,
      hour: Number(time.slice(0, 2)),
      minute: Number(time.slice(3, 5)),
    },
    { timeZone: zone, adjustForTimeZone: true, disambiguation: "earlier" },
  )
  return Option.isSome(zoned) ? DateTime.toEpochMillis(zoned.value) : null
}

const DURATION_UNIT = "(minutes?|mins?|m|hours?|hrs?|h|days?|d)"

const durationOf = (count: string, unit: string): number => {
  const n = count.startsWith("half") ? 0.5 : /^an?$/.test(count) ? 1 : Number(count)
  const size = unit.startsWith("d") ? DAY_MS : unit.startsWith("h") ? HOUR : MINUTE
  return Math.round(n * size)
}

/** Where a moment is said only by a bare hour, the words that may follow it: "at 8, then", "at 8 and". */
const endsAMoment = (rest: string): boolean => /^\s*(?:$|[,.;:!?)]|(?:and|then|to|or)\b)/.test(rest)

const onceOf = (text: string, now: number, zone: string): WhenWords | null => {
  if (!isZone(zone)) return null
  const once = /\bonce\b,?/.exec(text)
  const onceSpans: ReadonlyArray<Span> = once === null ? [] : [spanOf(once)]

  const relative =
    new RegExp(String.raw`\bin\s+(\d{1,4}|an?|half\s+an)\s*${DURATION_UNIT}\b`).exec(text) ??
    /(?<![\w:.])(\d{1,3})\s?(m|mins?|h|hrs?)\b/.exec(text)
  if (relative !== null) {
    const ahead = durationOf(relative[1] ?? "", relative[2] ?? "")
    if (ahead > 0)
      return {
        when: { _tag: "Once", at: now + ahead },
        spans: [...onceSpans, spanOf(relative)],
        assumedTime: false,
      }
  }

  const today = todayOf(now, zone)
  const used: Array<Span> = [...onceSpans]
  let date: LocalDate | null = null
  /** A day of a month said without its year: once passed, it is next year's. */
  let rolls = false
  let weekday: Weekday | null = null

  const named = new RegExp(
    String.raw`\b(?:on\s+)?(?:(\d{1,2})${ORDINAL}?\s+(?:of\s+)?(${MONTH_NAME})\b|(${MONTH_NAME})\s+(\d{1,2})${ORDINAL}?\b)(?:,?\s+(\d{4})\b)?`,
  ).exec(text)
  const iso = /\b(?:on\s+)?(\d{4})-(\d{2})-(\d{2})\b/.exec(text)
  if (iso !== null) {
    date = { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) }
    used.push(spanOf(iso))
  } else if (named !== null) {
    const monthName = named[2] ?? named[3] ?? ""
    const month = MONTHS.indexOf(monthName.slice(0, 3)) + 1
    const day = Number(named[1] ?? named[4])
    rolls = named[5] === undefined
    date = { year: rolls ? today.year : Number(named[5]), month, day }
    used.push(spanOf(named))
  } else {
    const relativeDay = /\b(today|tomorrow)\b/.exec(text)
    if (relativeDay !== null) {
      date = relativeDay[1] === "today" ? today : plusDays(today, 1)
      used.push(spanOf(relativeDay))
    } else {
      const day =
        /\b(?:(?:next|this)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\b/.exec(
          text,
        )
      // A short name stands for a day only with a time after it ("fri at 9"): "sat" is a verb too.
      const short =
        day !== null && day[1] !== undefined && day[1].length <= 5 && !day[1].endsWith("day")
      if (day !== null && (!short || timesIn(text.slice(day.index), []) !== null)) {
        weekday = dayOfName(day[1] ?? "")
        used.push(spanOf(day))
      }
    }
  }

  const times = timesIn(text, used)
  if (date === null && weekday === null) {
    if (times === null) return null
    if (times.weak && !endsAMoment(text.slice(times.end))) return null
  }
  const time = times?.times[0] ?? ASSUMED
  const spans = [...used, ...(times === null ? [] : times.spans.slice(0, 1))]

  let at: number | null
  if (date !== null) {
    at = instantOf(date, time, zone)
    if (at !== null && at <= now && rolls)
      at = instantOf({ ...date, year: date.year + 1 }, time, zone)
  } else if (weekday !== null) {
    const ahead = (WEEKDAYS.indexOf(weekday) - WEEKDAYS.indexOf(today.weekday) + 7) % 7
    at = instantOf(plusDays(today, ahead), time, zone)
    if (at !== null && at <= now) at = instantOf(plusDays(today, ahead + 7), time, zone)
  } else {
    at = instantOf(today, time, zone)
    if (at !== null && at <= now) at = instantOf(plusDays(today, 1), time, zone)
  }
  if (at === null) return null
  return { when: { _tag: "Once", at }, spans, assumedTime: times === null }
}

// --- The reader -------------------------------------------------------------------------------

/** The text in lower case, letter for letter, with every kind of space a plain one. */
const lowered = (text: string): string =>
  Array.from(text, (char) => {
    if (/\s/.test(char)) return " ".repeat(char.length)
    const lower = char.toLowerCase()
    return lower.length === char.length ? lower : char
  }).join("")

/** The spans in order, those that touch or are apart by spaces and commas alone made one. */
const merged = (text: string, spans: ReadonlyArray<Span>): ReadonlyArray<Span> => {
  const sorted = [...spans].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const out: Array<[number, number]> = []
  for (const [from, to] of sorted) {
    const last = out[out.length - 1]
    if (last !== undefined && (from <= last[1] || /^[\s,]*$/.test(text.slice(last[1], from)))) {
      last[1] = Math.max(last[1], to)
    } else out.push([from, to])
  }
  return out
}

/**
 * The moment a sentence says, and where its words are; `null` when it says none. `now` and `zone`
 * place a one-off moment ("tomorrow at 14:00") on the wall clock of the zone.
 */
export const whenWordsOf = (text: string, now: number, zone: string): WhenWords | null => {
  const low = lowered(text)
  const read =
    cronOf(low, text) ?? monthlyOf(low) ?? everyOf(low) ?? daysOf(low) ?? onceOf(low, now, zone)
  return read === null ? null : { ...read, spans: merged(low, read.spans) }
}
