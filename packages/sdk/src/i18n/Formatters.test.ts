import { assert, describe, it } from "@effect/vitest"
import { formatters } from "./Formatters.ts"

/** `Intl` puts U+00A0 or U+202F where a space is, depending on the ICU version. */
const plain = (s: string) => s.replace(/[  ]/g, " ")

const zone = { timeZone: "Europe/Paris" }
const en = formatters("en", zone)

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// Friday 11 December 2026, 16:00 in Paris.
const now = Date.UTC(2026, 11, 11, 15, 0)

describe("plural", () => {
  it("treats only 1 as singular in English", () => {
    const forms = { one: "session", other: "sessions" }
    assert.strictEqual(en.plural(0, forms), "sessions")
    assert.strictEqual(en.plural(1, forms), "session")
    assert.strictEqual(en.plural(2, forms), "sessions")
  })

  it("uses the zero form when given", () => {
    const forms = { zero: "none", one: "one", other: "several" }
    assert.strictEqual(en.plural(0, forms), "none")
    assert.strictEqual(en.plural(1, forms), "one")
    assert.strictEqual(en.plural(2, forms), "several")
  })
})

describe("distance", () => {
  it("says how far a day is, coarsely, either way", () => {
    const march = Date.UTC(2027, 2, 11, 12, 0)
    assert.strictEqual(en.distance(march, now), "in 3 months")
    assert.strictEqual(en.distance(now - 40 * DAY, now), "1 month ago")
    assert.strictEqual(en.distance(now + 3 * MINUTE, now), "in 3 minutes")
    assert.strictEqual(en.distance(Number.NaN, now), "")
  })
})

describe("relativeTime", () => {
  it("says just now under a minute, either way", () => {
    assert.strictEqual(en.relativeTime(now - 10 * SECOND, now), "just now")
    assert.strictEqual(en.relativeTime(now + 10 * SECOND, now), "just now")
  })

  it("counts minutes, then hours within the day", () => {
    assert.strictEqual(en.relativeTime(now - 3 * MINUTE, now), "3 minutes ago")
    assert.strictEqual(en.relativeTime(now - MINUTE, now), "1 minute ago")
    assert.strictEqual(en.relativeTime(now - 3 * HOUR, now), "3 hours ago")
  })

  it("says yesterday with the time", () => {
    const yesterday = Date.UTC(2026, 11, 10, 13, 2)
    assert.strictEqual(plain(en.relativeTime(yesterday, now)), "yesterday at 2:02 PM")
  })

  it("follows the calendar, not 24 hours", () => {
    const halfPastMidnight = Date.UTC(2026, 11, 11, 23, 30)
    const elevenPm = Date.UTC(2026, 11, 11, 22, 0)
    assert.strictEqual(plain(en.relativeTime(elevenPm, halfPastMidnight)), "yesterday at 11:00 PM")
  })

  it("counts days within a week", () => {
    assert.strictEqual(en.relativeTime(now - 3 * DAY, now), "3 days ago")
  })

  it("gives the date after a week, with the year when it is another", () => {
    assert.strictEqual(en.relativeTime(now - 10 * DAY, now), "Dec 1")
    const lastYear = Date.UTC(2025, 11, 11, 12, 0)
    assert.strictEqual(en.relativeTime(lastYear, now), "Dec 11, 2025")
  })

  it("speaks of the future too", () => {
    assert.strictEqual(en.relativeTime(now + 5 * MINUTE, now), "in 5 minutes")
    assert.strictEqual(en.relativeTime(now + 2 * DAY, now), "in 2 days")
  })
})

describe("duration", () => {
  it("writes compact English durations", () => {
    assert.strictEqual(en.duration(400), "<1s")
    assert.strictEqual(en.duration(2 * SECOND), "2s")
    assert.strictEqual(en.duration(72 * SECOND), "1m 12s")
    assert.strictEqual(en.duration(3 * HOUR + 5 * MINUTE), "3h 5m")
    assert.strictEqual(en.duration(MINUTE), "1m")
    assert.strictEqual(en.duration(3 * HOUR), "3h")
    assert.strictEqual(en.duration(2 * DAY), "2d")
    assert.strictEqual(en.duration(2 * DAY + 3 * HOUR), "2d 3h")
  })

  it("survives what is not a duration", () => {
    assert.strictEqual(en.duration(Number.NaN), "<1s")
    assert.strictEqual(en.duration(-5), "<1s")
  })
})

describe("numbers, dates and lists", () => {
  it("formats numbers, money, ratios and sizes", () => {
    assert.strictEqual(en.number(1234.5), "1,234.5")
    assert.strictEqual(en.usd(0.42), "$0.42")
    assert.strictEqual(en.usd(0.001), "<$0.01")
    assert.strictEqual(en.percent(0.42), "42%")
    assert.strictEqual(en.bytes(5_200), "5.2 kB")
    assert.strictEqual(en.bytes(5_000_000), "5 MB")
    assert.strictEqual(en.bytes(12), "12 bytes")
    // A machine's memory, by 1024, as macOS tells it.
    assert.strictEqual(en.memory(24 * 2 ** 30), "24 GB")
    assert.strictEqual(en.memory(512 * 2 ** 20), "512 MB")
  })

  it("formats days and times", () => {
    const at = Date.UTC(2026, 11, 1, 13, 2)
    assert.strictEqual(en.date(at, now), "Dec 1")
    assert.strictEqual(plain(en.time(at)), "2:02 PM")
    assert.strictEqual(plain(en.clock(at + 37_000)), "2:02:37 PM")
    assert.strictEqual(plain(en.dateTime(at)), "Dec 1, 2026, 2:02 PM")
  })

  it("says a day in words with its weekday, in the time zone", () => {
    // Monday 14 December 2026, 00:30 in Paris: still the 13th in UTC.
    const at = Date.UTC(2026, 11, 13, 23, 30)
    assert.strictEqual(en.longDate(at), "Monday, December 14")
  })

  it("names a chart's buckets in UTC, their own clock", () => {
    const day = Date.UTC(2026, 11, 7)
    assert.strictEqual(en.bucket(day, "week"), "Dec 7")
    assert.strictEqual(en.bucket(day, "day"), "Dec 7")
    assert.strictEqual(en.bucket(day, "month"), "Dec 2026")
    assert.strictEqual(plain(en.bucket(Date.UTC(2026, 11, 7, 14), "hour")), "Dec 7, 02:00 PM")
    assert.strictEqual(en.bucket(Number.NaN, "day"), "")
  })

  it("renders an invalid moment empty", () => {
    assert.strictEqual(en.relativeTime(Number.NaN, now), "")
    assert.strictEqual(en.date(Number.POSITIVE_INFINITY), "")
    assert.strictEqual(en.dateTime(Number.NaN), "")
    assert.strictEqual(en.time(Number.NaN), "")
  })

  it("joins lists", () => {
    assert.strictEqual(en.list(["api", "web", "docs"]), "api, web, and docs")
    assert.strictEqual(en.list(["api", "web"], "disjunction"), "api or web")
  })

  it("shares the formatters of a language when no option is given", () => {
    assert.strictEqual(formatters("en"), formatters("en"))
    assert.strictEqual(formatters("en").locale, "en-US")
  })
})

describe("day", () => {
  it("names today, tomorrow and yesterday by word", () => {
    assert.strictEqual(en.day("2026-12-11", now), "today")
    assert.strictEqual(en.day("2026-12-12", now), "tomorrow")
    assert.strictEqual(en.day("2026-12-10", now), "yesterday")
  })

  it("counts days within a week, either way", () => {
    assert.strictEqual(en.day("2026-12-09", now), "2 days ago")
    assert.strictEqual(en.day("2026-12-14", now), "in 3 days")
  })

  it("gives the date after a week, with the year when it is another", () => {
    assert.strictEqual(en.day("2026-12-25", now), "Dec 25")
    assert.strictEqual(en.day("2027-01-20", now), "Jan 20, 2027")
  })

  it("reads today in its time zone, not in UTC", () => {
    // 23:30 in Paris on the 11th is already the 12th in Tokyo.
    const late = Date.UTC(2026, 11, 11, 22, 30)
    assert.strictEqual(en.day("2026-12-11", late), "today")
    assert.strictEqual(
      formatters("en", { timeZone: "Asia/Tokyo" }).day("2026-12-12", late),
      "today",
    )
  })

  it("is empty for what is not a day", () => {
    assert.strictEqual(en.day("2026-02-30", now), "")
    assert.strictEqual(en.day("tomorrow", now), "")
  })
})
