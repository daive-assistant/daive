import { assert, describe, it } from "@effect/vitest"
import { DEFAULT_LATE, type When } from "../../contracts/index.ts"
import {
  atOfLocalInput,
  LATE_CHOICES,
  lateChoiceOf,
  latePolicyOf,
  localInputOf,
  sentenceRead,
  toggledDay,
  WHEN_KINDS,
  whenOfKind,
  withoutTime,
  withTime,
} from "./whenModel.ts"

const NOW = Date.parse("2026-12-18T14:20:00Z")
const WEEKDAYS_9: When = { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri"], at: ["09:30"] }

describe("the moment a person picks", () => {
  it("keeps what still means something when its kind changes", () => {
    assert.strictEqual(whenOfKind("Days", WEEKDAYS_9, NOW), WEEKDAYS_9)
    assert.deepStrictEqual(whenOfKind("Monthly", WEEKDAYS_9, NOW), {
      _tag: "Monthly",
      day: 1,
      at: "09:30",
    })
    assert.deepStrictEqual(whenOfKind("Every", WEEKDAYS_9, NOW), {
      _tag: "Every",
      minutes: 60,
      days: ["mon", "tue", "wed", "thu", "fri"],
    })
    assert.deepStrictEqual(whenOfKind("Cron", WEEKDAYS_9, NOW), {
      _tag: "Cron",
      expression: "0 9 * * 1-5",
    })
    const once = whenOfKind("Once", WEEKDAYS_9, NOW)
    assert.isTrue(
      once._tag === "Once" && once.at > NOW + 3_600_000 - 1 && once.at % 3_600_000 === 0,
    )
    // Every kind is offered, each gives itself back.
    for (const kind of WHEN_KINDS) assert.strictEqual(whenOfKind(kind, WEEKDAYS_9, NOW)._tag, kind)
  })

  it("never leaves a moment on no day, nor at no time", () => {
    assert.deepStrictEqual(toggledDay(["mon"], "mon"), ["mon"])
    assert.deepStrictEqual(toggledDay(["fri", "mon"], "wed"), ["mon", "wed", "fri"])
    assert.deepStrictEqual(toggledDay(["mon", "wed"], "mon"), ["wed"])
    assert.deepStrictEqual(withTime(["09:00"]), ["09:00", "10:00"])
    assert.deepStrictEqual(withTime(["23:30"]), ["23:30"])
    assert.deepStrictEqual(withoutTime(["09:00", "17:30"], 0), ["17:30"])
    assert.deepStrictEqual(withoutTime(["09:00"], 0), ["09:00"])
  })

  it("reads a one-off moment back as it was typed, in the browser's zone", () => {
    const typed = "2026-12-19T09:00"
    const at = atOfLocalInput(typed)
    assert.isNotNull(at)
    assert.strictEqual(localInputOf(at ?? 0), typed)
    assert.isNull(atOfLocalInput(""))
    assert.isNull(atOfLocalInput("tomorrow"))
  })

  it("offers what to do with a missed time, and keeps one it does not offer", () => {
    for (const choice of LATE_CHOICES)
      assert.strictEqual(lateChoiceOf(latePolicyOf(choice)), choice)
    assert.strictEqual(lateChoiceOf(DEFAULT_LATE), "within720")
    assert.isNull(lateChoiceOf({ run: "once", within: 90 }))
    assert.strictEqual(lateChoiceOf({ run: "skip", within: 30 }), "skip")
  })

  it("sets the moment from a sentence typed at its head, or says it cannot", () => {
    assert.deepStrictEqual(sentenceRead("every weekday at 9", NOW, "Europe/Paris"), {
      _tag: "Read",
      when: { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri"], at: ["09:00"] },
      assumedTime: false,
    })
    assert.deepStrictEqual(sentenceRead("every monday", NOW, "Europe/Paris"), {
      _tag: "Read",
      when: { _tag: "Days", days: ["mon"], at: ["09:00"] },
      assumedTime: true,
    })
    assert.deepStrictEqual(sentenceRead("  ", NOW, "Europe/Paris"), { _tag: "Empty" })
    assert.deepStrictEqual(sentenceRead("fix the pipeline", NOW, "Europe/Paris"), {
      _tag: "Unread",
    })
  })
})
