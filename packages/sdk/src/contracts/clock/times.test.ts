import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { ClockMessages } from "./messages.ts"
import { CRON_COUNT_LIMIT, duesOf, nextOf, perDayOf, upcoming, whenIssue } from "./times.ts"
import { DEFAULT_LATE, LatePolicy, When } from "./When.ts"

const PARIS = "Europe/Paris"
const NEW_YORK = "America/New_York"
const UTC = "UTC"

const at = (iso: string): number => Date.parse(iso)
const iso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString())
const isos = (times: ReadonlyArray<number>) => times.map((t) => new Date(t).toISOString())

const days = (d: When & { _tag: "Days" }) => d
const weekdays = ["mon", "tue", "wed", "thu", "fri"] as const
const everyDay = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const

describe("When", () => {
  it("decodes every kind and refuses a wall time that is not one", () => {
    const decode = Schema.decodeUnknownSync(When)
    assert.deepStrictEqual(decode({ _tag: "Monthly", at: "09:00", day: "last" }), {
      _tag: "Monthly",
      at: "09:00",
      day: "last",
    })
    assert.throws(() => decode({ _tag: "Days", days: ["mon"], at: ["24:00"] }))
    assert.throws(() => decode({ _tag: "Days", days: [], at: ["09:00"] }))
    assert.throws(() => decode({ _tag: "Every", minutes: 0 }))
    assert.throws(() => decode({ _tag: "Every", minutes: 1441 }))
    assert.deepStrictEqual(Schema.decodeUnknownSync(LatePolicy)(DEFAULT_LATE), DEFAULT_LATE)
    assert.throws(() => Schema.decodeUnknownSync(LatePolicy)({ run: "once", within: 0 }))
  })
})

describe("nextOf", () => {
  it("Once: strictly after, then none", () => {
    const once: When = { _tag: "Once", at: at("2026-06-01T10:00:00Z") }
    assert.strictEqual(
      iso(nextOf(once, at("2026-06-01T09:00:00Z"), PARIS)),
      "2026-06-01T10:00:00.000Z",
    )
    assert.strictEqual(nextOf(once, at("2026-06-01T10:00:00Z"), PARIS), null)
  })

  it("Days: weekdays at two times, in the zone it is given", () => {
    const when = days({ _tag: "Days", days: [...weekdays], at: ["17:30", "09:00"] })
    // Friday 9 January 2026, 17:00 in Paris (UTC+1).
    assert.deepStrictEqual(isos(upcoming(when, at("2026-01-09T16:00:00Z"), 3, PARIS)), [
      "2026-01-09T16:30:00.000Z",
      "2026-01-12T08:00:00.000Z",
      "2026-01-12T16:30:00.000Z",
    ])
    assert.deepStrictEqual(isos(upcoming(when, at("2026-01-09T16:00:00Z"), 2, NEW_YORK)), [
      "2026-01-09T22:30:00.000Z",
      "2026-01-12T14:00:00.000Z",
    ])
  })

  it("Days: 02:30 the day of summer time rings once, at 03:30 (frozen)", () => {
    const when = days({ _tag: "Days", days: [...everyDay], at: ["02:30"] })
    assert.deepStrictEqual(isos(upcoming(when, at("2026-03-28T12:00:00Z"), 2, PARIS)), [
      "2026-03-29T01:30:00.000Z",
      "2026-03-30T00:30:00.000Z",
    ])
    assert.deepStrictEqual(isos(upcoming(when, at("2026-03-07T12:00:00Z"), 2, NEW_YORK)), [
      "2026-03-08T07:30:00.000Z",
      "2026-03-09T06:30:00.000Z",
    ])
  })

  it("Days: an hour that happens twice rings once, the first", () => {
    const paris = days({ _tag: "Days", days: [...everyDay], at: ["02:30"] })
    assert.deepStrictEqual(isos(upcoming(paris, at("2026-10-24T12:00:00Z"), 2, PARIS)), [
      "2026-10-25T00:30:00.000Z",
      "2026-10-26T01:30:00.000Z",
    ])
    const ny = days({ _tag: "Days", days: [...everyDay], at: ["01:30"] })
    assert.deepStrictEqual(isos(upcoming(ny, at("2026-10-31T12:00:00Z"), 2, NEW_YORK)), [
      "2026-11-01T05:30:00.000Z",
      "2026-11-02T06:30:00.000Z",
    ])
  })

  it("Every 90 the day of summer time: the same wall times as the day before, 02:x left out", () => {
    const when: When = { _tag: "Every", minutes: 90 }
    assert.deepStrictEqual(isos(upcoming(when, at("2026-03-28T22:59:00Z"), 4, PARIS)), [
      "2026-03-28T23:00:00.000Z", // 00:00 CET
      "2026-03-29T00:30:00.000Z", // 01:30 CET
      "2026-03-29T01:00:00.000Z", // 03:00 CEST
      "2026-03-29T02:30:00.000Z", // 04:30 CEST
    ])
    assert.strictEqual(perDayOf(when, PARIS), 16)
  })

  it("Every 30 the day of winter time: each wall time once, the first", () => {
    const when: When = { _tag: "Every", minutes: 30, between: ["01:30", "03:00"] }
    const day = upcoming(when, at("2026-10-24T22:00:00Z"), 4, PARIS)
    assert.deepStrictEqual(isos(day), [
      "2026-10-24T23:30:00.000Z", // 01:30 CEST
      "2026-10-25T00:00:00.000Z", // 02:00 CEST
      "2026-10-25T00:30:00.000Z", // 02:30 CEST
      "2026-10-25T02:00:00.000Z", // 03:00 CET
    ])
    assert.strictEqual(
      duesOf(when, at("2026-10-24T22:00:00Z"), at("2026-10-25T22:00:00Z"), PARIS).count,
      4,
    )
  })

  it("Every hour the day of summer time in New York: 02:00 is left out", () => {
    const when: When = { _tag: "Every", minutes: 60, between: ["01:00", "04:00"] }
    assert.deepStrictEqual(isos(upcoming(when, at("2026-03-08T05:00:00Z"), 4, NEW_YORK)), [
      "2026-03-08T06:00:00.000Z",
      "2026-03-08T07:00:00.000Z",
      "2026-03-08T08:00:00.000Z",
      "2026-03-09T05:00:00.000Z",
    ])
  })

  it("Every keeps to its days and its span", () => {
    const when: When = { _tag: "Every", minutes: 45, between: ["09:00", "10:30"], days: ["sat"] }
    // Thursday 1 January 2026, in UTC.
    assert.deepStrictEqual(isos(upcoming(when, at("2026-01-01T12:00:00Z"), 4, UTC)), [
      "2026-01-03T09:00:00.000Z",
      "2026-01-03T09:45:00.000Z",
      "2026-01-03T10:30:00.000Z",
      "2026-01-10T09:00:00.000Z",
    ])
  })

  it("Monthly: the 29th leaves February out but on a leap year, the last day is the month's", () => {
    const the29th: When = { _tag: "Monthly", at: "09:00", day: 29 }
    assert.deepStrictEqual(isos(upcoming(the29th, at("2027-01-30T00:00:00Z"), 1, UTC)), [
      "2027-03-29T09:00:00.000Z",
    ])
    assert.deepStrictEqual(isos(upcoming(the29th, at("2028-01-30T00:00:00Z"), 1, UTC)), [
      "2028-02-29T09:00:00.000Z",
    ])
    const last: When = { _tag: "Monthly", at: "09:00", day: "last" }
    assert.deepStrictEqual(isos(upcoming(last, at("2027-01-31T12:00:00Z"), 4, UTC)), [
      "2027-02-28T09:00:00.000Z",
      "2027-03-31T09:00:00.000Z",
      "2027-04-30T09:00:00.000Z",
      "2027-05-31T09:00:00.000Z",
    ])
    assert.deepStrictEqual(isos(upcoming(last, at("2028-02-01T00:00:00Z"), 1, PARIS)), [
      "2028-02-29T08:00:00.000Z",
    ])
    const the31st: When = { _tag: "Monthly", at: "09:00", day: 31 }
    assert.deepStrictEqual(isos(upcoming(the31st, at("2027-01-31T12:00:00Z"), 2, UTC)), [
      "2027-03-31T09:00:00.000Z",
      "2027-05-31T09:00:00.000Z",
    ])
  })

  it("Cron: five fields in the zone; 31 February never happens", () => {
    const when: When = { _tag: "Cron", expression: "0 9 * * 1" }
    assert.strictEqual(
      iso(nextOf(when, at("2026-01-01T00:00:00Z"), NEW_YORK)),
      "2026-01-05T14:00:00.000Z",
    )
    assert.strictEqual(nextOf({ _tag: "Cron", expression: "0 9 31 2 *" }, 0, UTC), null)
    assert.strictEqual(nextOf({ _tag: "Cron", expression: "0 0 9 * * *" }, 0, UTC), null)
    assert.strictEqual(nextOf(when, 0, "Nowhere/Atlantis"), null)
  })
})

describe("duesOf", () => {
  it("counts ten days away as one latest and its count", () => {
    const when = days({ _tag: "Days", days: [...everyDay], at: ["09:00"] })
    const due = duesOf(when, at("2026-02-01T10:00:00Z"), at("2026-02-11T10:00:00Z"), UTC)
    assert.deepStrictEqual(
      { latest: iso(due.latest), count: due.count, capped: due.capped },
      { latest: "2026-02-11T09:00:00.000Z", count: 10, capped: false },
    )
  })

  it("keeps a time that falls on `to`, never one on `from`", () => {
    const when = days({ _tag: "Days", days: [...everyDay], at: ["09:00"] })
    const nine = at("2026-02-01T09:00:00Z")
    assert.deepStrictEqual(duesOf(when, nine - 60_000, nine, UTC), {
      latest: nine,
      count: 1,
      capped: false,
    })
    assert.deepStrictEqual(duesOf(when, nine, nine + 60_000, UTC), {
      latest: null,
      count: 0,
      capped: false,
    })
    const every: When = { _tag: "Every", minutes: 60 }
    assert.deepStrictEqual(duesOf(every, nine - 1, nine, UTC), {
      latest: nine,
      count: 1,
      capped: false,
    })
    assert.deepStrictEqual(duesOf(every, nine, nine + 1, UTC), {
      latest: null,
      count: 0,
      capped: false,
    })
  })

  it("Once: in ]from, to] or nothing", () => {
    const once: When = { _tag: "Once", at: 1_000 }
    assert.deepStrictEqual(duesOf(once, 0, 1_000, UTC), { latest: 1_000, count: 1, capped: false })
    assert.deepStrictEqual(duesOf(once, 1_000, 2_000, UTC), {
      latest: null,
      count: 0,
      capped: false,
    })
  })

  it("stops counting a cron expression at the limit, its latest still exact", () => {
    const when: When = { _tag: "Cron", expression: "* * * * *" }
    const to = at("2026-03-31T12:34:00Z")
    const due = duesOf(when, at("2026-03-01T00:00:00Z"), to, UTC)
    assert.deepStrictEqual(due, { latest: to, count: CRON_COUNT_LIMIT, capped: true })
  })

  it("counts Every over a month by arithmetic, the clock change included", () => {
    const when: When = { _tag: "Every", minutes: 15, between: ["09:00", "18:00"] }
    // March 2026 in Paris: 31 days of 37 times each.
    const due = duesOf(when, at("2026-02-28T23:00:00Z"), at("2026-03-31T22:00:00Z"), PARIS)
    assert.strictEqual(due.count, 31 * 37)
    assert.strictEqual(iso(due.latest), "2026-03-31T16:00:00.000Z")
  })

  it("says the same times as nextOf, kind by kind, in two zones", () => {
    const whens: ReadonlyArray<When> = [
      { _tag: "Every", minutes: 90 },
      { _tag: "Every", minutes: 25, between: ["01:10", "03:50"], days: ["sun", "wed"] },
      { _tag: "Every", minutes: 7, between: ["00:00", "02:59"] },
      { _tag: "Days", days: ["mon", "sun"], at: ["02:30", "09:00", "01:30"] },
      { _tag: "Monthly", at: "02:30", day: "last" },
      { _tag: "Monthly", at: "23:59", day: 30 },
      { _tag: "Cron", expression: "*/20 1-3 * * *" },
      { _tag: "Once", at: at("2026-03-29T01:30:00Z") },
    ]
    // A seeded generator: the same spans on every run.
    let seed = 42
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      return seed / 2_147_483_648
    }
    const start = at("2026-01-01T00:00:00Z")
    for (const zone of [PARIS, NEW_YORK]) {
      for (const when of whens) {
        for (let i = 0; i < 12; i++) {
          const from =
            start + Math.floor(random() * 330) * 86_400_000 + Math.floor(random() * 86_400_000)
          const to = from + Math.floor(random() * 40 * 86_400_000)
          const listed: Array<number> = []
          for (let t = nextOf(when, from, zone); t !== null && t <= to; t = nextOf(when, t, zone))
            listed.push(t)
          const due = duesOf(when, from, to, zone)
          const label = `${JSON.stringify(when)} in ${zone} from ${iso(from)} to ${iso(to)}`
          assert.strictEqual(due.count, listed.length, label)
          assert.strictEqual(due.latest, listed.at(-1) ?? null, label)
        }
      }
    }
  })
})

describe("perDayOf", () => {
  it("says how many times on a day it runs", () => {
    assert.strictEqual(
      perDayOf({ _tag: "Every", minutes: 15, between: ["09:00", "18:00"] }, PARIS),
      37,
    )
    assert.strictEqual(perDayOf({ _tag: "Every", minutes: 1 }, PARIS), 1440)
    assert.strictEqual(
      perDayOf({ _tag: "Days", days: ["mon"], at: ["09:00", "17:30", "09:00"] }, PARIS),
      2,
    )
    assert.strictEqual(perDayOf({ _tag: "Monthly", at: "09:00", day: 1 }, PARIS), 1)
    assert.strictEqual(perDayOf({ _tag: "Cron", expression: "*/10 9-17 * * 1-5" }, NEW_YORK), 54)
    assert.strictEqual(perDayOf({ _tag: "Cron", expression: "0 9 31 2 *" }, PARIS), 0)
  })
})

describe("whenIssue", () => {
  const now = at("2026-06-01T12:00:00Z")
  it("says why a time cannot be kept", () => {
    assert.deepStrictEqual(
      whenIssue({ _tag: "Cron", expression: "0 9 31 2 *" }, PARIS, now),
      ClockMessages.text("issue.never"),
    )
    assert.deepStrictEqual(
      whenIssue({ _tag: "Cron", expression: "0 0 9 * * *" }, PARIS, now),
      ClockMessages.text("issue.cronFields"),
    )
    assert.deepStrictEqual(
      whenIssue({ _tag: "Cron", expression: "0 9 L * *" }, PARIS, now),
      ClockMessages.text("issue.cronUnreadable", { expression: "0 9 L * *" }),
    )
    assert.deepStrictEqual(
      whenIssue({ _tag: "Every", minutes: 30, between: ["18:00", "09:00"] }, PARIS, now),
      ClockMessages.text("issue.between"),
    )
    assert.deepStrictEqual(
      whenIssue({ _tag: "Once", at: now }, PARIS, now),
      ClockMessages.text("issue.past"),
    )
    assert.deepStrictEqual(
      whenIssue({ _tag: "Days", days: ["mon"], at: ["09:00"] }, "Nowhere/Atlantis", now),
      ClockMessages.text("issue.zone", { zone: "Nowhere/Atlantis" }),
    )
  })

  it("says nothing of one that can", () => {
    for (const when of [
      { _tag: "Once", at: now + 1 },
      { _tag: "Every", minutes: 90 },
      { _tag: "Days", days: ["mon"], at: ["09:00"] },
      { _tag: "Monthly", at: "09:00", day: 31 },
      { _tag: "Monthly", at: "09:00", day: "last" },
      { _tag: "Cron", expression: " 0 9 * * 1-5 " },
    ] satisfies ReadonlyArray<When>)
      assert.strictEqual(whenIssue(when, NEW_YORK, now), null)
  })
})
