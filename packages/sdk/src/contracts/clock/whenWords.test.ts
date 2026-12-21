import { assert, describe, it } from "@effect/vitest"
import { formatters, type Text } from "../../i18n/index.ts"
import { ClockMessages } from "./messages.ts"
import type { When } from "./When.ts"
import { whenText } from "./whenText.ts"
import { whenWordsOf } from "./whenWords.ts"

const ZONE = "Europe/Paris"
/** Thursday 17 December 2026, 18:10 in Paris. */
const NOW = Date.UTC(2026, 11, 17, 17, 10)
const paris = (day: number, hour: number, minute = 0, month = 12, year = 2026) =>
  Date.UTC(year, month - 1, day, hour - 1, minute)

const read = (text: string) => whenWordsOf(text, NOW, ZONE)
const when = (text: string) => read(text)?.when ?? null

/** A `Text` of `core.clock`, in English, on the wall clock of `zone`. */
const said = (text: Text, zone: string): string => {
  if ("literal" in text) return text.literal
  const message: unknown =
    ClockMessages.messages.en[text.key.replace(/^core\.clock\./, "") as "perDay"]
  if (typeof message === "string") return message
  const call = message as (params: unknown, f: ReturnType<typeof formatters>) => string
  return call(text.params, formatters("en", { timeZone: zone }))
}

const WEEKDAYS_ONLY = ["mon", "tue", "wed", "thu", "fri"] as const
const SEVEN = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const

describe("whenWordsOf", () => {
  describe("reads every row of the grammar", () => {
    const rows: ReadonlyArray<readonly [string, When]> = [
      // Every { minutes }
      ["every 15 minutes", { _tag: "Every", minutes: 15 }],
      ["every 2 hours", { _tag: "Every", minutes: 120 }],
      ["hourly", { _tag: "Every", minutes: 60 }],
      ["Every minute", { _tag: "Every", minutes: 1 }],
      ["every 45m", { _tag: "Every", minutes: 45 }],
      // between, days
      [
        "every 30 minutes from 8 to 19",
        { _tag: "Every", minutes: 30, between: ["08:00", "19:00"] },
      ],
      ["every hour 08:00 to 19:00", { _tag: "Every", minutes: 60, between: ["08:00", "19:00"] }],
      [
        "every 15 minutes between 8:00 and 19:00",
        { _tag: "Every", minutes: 15, between: ["08:00", "19:00"] },
      ],
      ["every 10 minutes on weekdays", { _tag: "Every", minutes: 10, days: [...WEEKDAYS_ONLY] }],
      [
        "every 20 minutes from 9 to 17 on monday and friday",
        { _tag: "Every", minutes: 20, between: ["09:00", "17:00"], days: ["mon", "fri"] },
      ],
      // Days, the seven
      ["every day at 9", { _tag: "Days", days: [...SEVEN], at: ["09:00"] }],
      ["daily at 9 and 17:30", { _tag: "Days", days: [...SEVEN], at: ["09:00", "17:30"] }],
      ["every morning", { _tag: "Days", days: [...SEVEN], at: ["09:00"] }],
      ["every evening", { _tag: "Days", days: [...SEVEN], at: ["18:00"] }],
      // Days, some
      ["every weekday at 9", { _tag: "Days", days: [...WEEKDAYS_ONLY], at: ["09:00"] }],
      ["every monday and thursday at 14:00", { _tag: "Days", days: ["mon", "thu"], at: ["14:00"] }],
      ["mon, wed at 9am", { _tag: "Days", days: ["mon", "wed"], at: ["09:00"] }],
      ["every weekday morning", { _tag: "Days", days: [...WEEKDAYS_ONLY], at: ["09:00"] }],
      ["on weekends at 8pm", { _tag: "Days", days: ["sat", "sun"], at: ["20:00"] }],
      ["tuesdays at 12:15", { _tag: "Days", days: ["tue"], at: ["12:15"] }],
      // Monthly
      ["every month on the 1st at 9", { _tag: "Monthly", day: 1, at: "09:00" }],
      ["on the last day of the month at 18:00", { _tag: "Monthly", day: "last", at: "18:00" }],
      ["monthly on the 15th at 7am", { _tag: "Monthly", day: 15, at: "07:00" }],
      // Once
      ["tomorrow at 14:00", { _tag: "Once", at: paris(18, 14) }],
      ["tomorrow 9am", { _tag: "Once", at: paris(18, 9) }],
      ["friday at 9", { _tag: "Once", at: paris(18, 9) }],
      ["thursday at 9", { _tag: "Once", at: paris(24, 9) }],
      ["in 2 hours", { _tag: "Once", at: NOW + 2 * 3_600_000 }],
      ["45m", { _tag: "Once", at: NOW + 45 * 60_000 }],
      ["3pm", { _tag: "Once", at: paris(18, 15) }],
      ["at 19:00", { _tag: "Once", at: paris(17, 19) }],
      ["on 24 dec at 10", { _tag: "Once", at: paris(24, 10) }],
      ["on 3 dec at 10", { _tag: "Once", at: paris(3, 10, 0, 12, 2027) }],
      ["jan 5 at 8:30", { _tag: "Once", at: paris(5, 8, 30, 1, 2027) }],
      // Cron
      ["cron 0 9 * * 1-5", { _tag: "Cron", expression: "0 9 * * 1-5" }],
    ]
    for (const [text, expected] of rows)
      it(text, () => {
        assert.deepStrictEqual(when(text), expected)
      })
  })

  it("is case-insensitive, and finds the moment anywhere in the line", () => {
    const words = read("Summarize what merged EVERY WEEKDAY AT 8, in api")
    assert.deepStrictEqual(words?.when, { _tag: "Days", days: [...WEEKDAYS_ONLY], at: ["08:00"] })
    assert.isFalse(words?.assumedTime)
  })

  it("reads 8 as 08:00 and 8pm as 20:00", () => {
    assert.deepStrictEqual(when("every day at 8"), {
      _tag: "Days",
      days: [...SEVEN],
      at: ["08:00"],
    })
    assert.deepStrictEqual(when("every day at 8pm"), {
      _tag: "Days",
      days: [...SEVEN],
      at: ["20:00"],
    })
    assert.deepStrictEqual(when("every day at 12am"), {
      _tag: "Days",
      days: [...SEVEN],
      at: ["00:00"],
    })
  })

  it("takes 09:00 when no time is said, and says so", () => {
    const monday = read("every monday, weekly digest")
    assert.deepStrictEqual(monday?.when, { _tag: "Days", days: ["mon"], at: ["09:00"] })
    assert.isTrue(monday?.assumedTime)
    assert.isTrue(read("every month on the 1st")?.assumedTime)
    const tomorrow = read("tomorrow, review the release")
    assert.deepStrictEqual(tomorrow?.when, { _tag: "Once", at: paris(18, 9) })
    assert.isTrue(tomorrow?.assumedTime)
    assert.isFalse(read("every morning")?.assumedTime)
  })

  it("covers exactly the moment's words", () => {
    const rest = (text: string) => {
      const words = read(text)
      assert.isNotNull(words)
      let out = ""
      let at = 0
      for (const [from, to] of words?.spans ?? []) {
        out += `${text.slice(at, from)}|`
        at = to
      }
      return out + text.slice(at)
    }
    assert.strictEqual(
      rest("every weekday at 8, summarize what merged yesterday in api"),
      "|, summarize what merged yesterday in api",
    )
    assert.strictEqual(rest("weekly digest every monday at 9"), "weekly digest |")
    assert.strictEqual(rest("run the tests every 15 minutes on weekdays"), "run the tests |")
    assert.strictEqual(
      rest("Review the release tomorrow at 14:00, then tell me"),
      "Review the release |, then tell me",
    )
    assert.strictEqual(rest("cron 0 9 * * 1-5, sync the board"), "|, sync the board")
    assert.strictEqual(rest("every month on the 1st at 9 send the invoice"), "| send the invoice")
  })

  describe("reads back what whenText writes, for every kind", () => {
    const whens: ReadonlyArray<When> = [
      { _tag: "Once", at: paris(18, 9) },
      { _tag: "Once", at: paris(3, 14, 45, 2, 2027) },
      { _tag: "Once", at: paris(31, 0, 0, 12) },
      { _tag: "Every", minutes: 1 },
      { _tag: "Every", minutes: 15 },
      { _tag: "Every", minutes: 60 },
      { _tag: "Every", minutes: 120 },
      { _tag: "Every", minutes: 90, between: ["09:00", "18:00"], days: [...WEEKDAYS_ONLY] },
      { _tag: "Every", minutes: 5, between: ["00:00", "23:59"] },
      { _tag: "Every", minutes: 30, days: ["sat", "sun"] },
      { _tag: "Every", minutes: 45, days: ["mon"] },
      { _tag: "Every", minutes: 20, days: ["mon", "wed", "fri"] },
      { _tag: "Days", days: [...SEVEN], at: ["09:00"] },
      { _tag: "Days", days: [...WEEKDAYS_ONLY], at: ["09:00", "17:30"] },
      { _tag: "Days", days: ["sat", "sun"], at: ["10:00"] },
      { _tag: "Days", days: ["mon"], at: ["08:15"] },
      { _tag: "Days", days: ["mon", "fri"], at: ["08:15"] },
      { _tag: "Days", days: ["tue", "thu", "sat"], at: ["07:00", "12:00", "23:45"] },
      { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri", "sat"], at: ["00:00"] },
      { _tag: "Monthly", day: 1, at: "09:00" },
      { _tag: "Monthly", day: 2, at: "13:05" },
      { _tag: "Monthly", day: 3, at: "06:00" },
      { _tag: "Monthly", day: 11, at: "09:00" },
      { _tag: "Monthly", day: 22, at: "09:00" },
      { _tag: "Monthly", day: 31, at: "21:00" },
      { _tag: "Monthly", day: "last", at: "18:00" },
      { _tag: "Cron", expression: "0 9 * * 1-5" },
      { _tag: "Cron", expression: "*/10 9-17 * * 1-5" },
      { _tag: "Cron", expression: "0,30 8 1,15 * *" },
    ]
    for (const zone of [ZONE, "America/New_York", "Asia/Tokyo"])
      for (const w of whens) {
        const sentence = said(whenText(w), zone)
        it(`${zone}: ${sentence}`, () => {
          const words = whenWordsOf(sentence, NOW, zone)
          assert.deepStrictEqual(words?.when, w)
          // The whole sentence is the moment.
          assert.deepStrictEqual(words?.spans, [[0, sentence.length]])
        })
      }
  })

  it("finds no moment in sentences that say none", () => {
    const verbs = [
      "fix",
      "review",
      "summarize",
      "rebase",
      "label",
      "close the loop on",
      "write a test for",
      "look at",
      "explain",
      "rename",
    ]
    const objects = [
      "the failing pipeline in api",
      "what merged yesterday",
      "the 2 flaky tests",
      "8 files in billing",
      "issue 42",
      "the release notes of v1.2",
      "the merge request that touches the README",
      "every open merge request",
      "the 3 comments on my review",
      "the dashboard and its 12 charts",
      "the invoice totals",
      "the docs of the scripts plugin",
      "the first week of work",
      "the onboarding guide for new people",
      "the agent that reviews code",
      "each failing job",
      "the schema of version 2",
      "the month view of the calendar component",
      "the 404 page",
      "the parser of cron-like strings",
    ]
    const sentences = verbs.flatMap((verb) => objects.map((object) => `${verb} ${object}`))
    assert.strictEqual(sentences.length, 200)
    for (const sentence of sentences) assert.isNull(read(sentence), sentence)
    assert.isNull(read(""))
  })

  it("reads no one-off moment in a zone it does not know", () => {
    assert.isNull(whenWordsOf("tomorrow at 9", NOW, "Mars/Olympus"))
    assert.deepStrictEqual(whenWordsOf("every day at 9", NOW, "Mars/Olympus")?.when, {
      _tag: "Days",
      days: [...SEVEN],
      at: ["09:00"],
    })
  })
})
