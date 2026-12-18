import { assert, describe, it } from "@effect/vitest"
import { CatalogRegistry, copyIssues, type Text } from "../../i18n/index.ts"
import { coreCatalogs } from "../index.ts"
import { ClockMessages } from "./messages.ts"
import { lateText, whenText } from "./whenText.ts"

const registry = new CatalogRegistry()
for (const catalog of coreCatalogs) registry.register(catalog)
const said = (text: Text | null) => (text === null ? null : registry.render(text, "en"))

describe("whenText", () => {
  it("is a registered catalog that keeps the copy rules", () => {
    assert.include(coreCatalogs, ClockMessages)
    assert.deepStrictEqual(copyIssues(ClockMessages), [])
  })

  it("says each kind in a sentence", () => {
    assert.strictEqual(
      said(
        whenText({
          _tag: "Days",
          days: ["fri", "mon", "tue", "wed", "thu"],
          at: ["17:30", "09:00"],
        }),
      ),
      "Every weekday at 09:00 and 17:30",
    )
    assert.strictEqual(
      said(
        whenText({
          _tag: "Days",
          days: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"],
          at: ["09:00"],
        }),
      ),
      "Every day at 09:00",
    )
    assert.strictEqual(
      said(whenText({ _tag: "Days", days: ["sun", "sat"], at: ["10:00"] })),
      "On weekends at 10:00",
    )
    assert.strictEqual(
      said(whenText({ _tag: "Days", days: ["fri", "mon"], at: ["08:15"] })),
      "On Monday and Friday at 08:15",
    )
    assert.strictEqual(
      said(
        whenText({
          _tag: "Every",
          minutes: 90,
          between: ["09:00", "18:00"],
          days: ["mon", "tue", "wed", "thu", "fri"],
        }),
      ),
      "Every 90 minutes from 09:00 to 18:00, every weekday",
    )
    assert.strictEqual(said(whenText({ _tag: "Every", minutes: 120 })), "Every 2 hours")
    assert.strictEqual(said(whenText({ _tag: "Every", minutes: 1 })), "Every minute")
    assert.strictEqual(
      said(whenText({ _tag: "Monthly", at: "09:00", day: 1 })),
      "Every month on the 1st at 09:00",
    )
    assert.strictEqual(
      said(whenText({ _tag: "Monthly", at: "09:00", day: 22 })),
      "Every month on the 22nd at 09:00",
    )
    assert.strictEqual(
      said(whenText({ _tag: "Monthly", at: "09:00", day: 11 })),
      "Every month on the 11th at 09:00",
    )
    assert.strictEqual(
      said(whenText({ _tag: "Monthly", at: "18:00", day: "last" })),
      "Every month on its last day at 18:00",
    )
    assert.strictEqual(
      said(whenText({ _tag: "Cron", expression: " */10 9-17 * * 1-5 " })),
      "On the cron schedule */10 9-17 * * 1-5",
    )
    assert.match(
      said(whenText({ _tag: "Once", at: Date.UTC(2026, 11, 18, 9) })) ?? "",
      /^Once, on Dec 18, 2026/,
    )
  })

  it("says how often, and how many were missed", () => {
    assert.strictEqual(said(ClockMessages.text("perDay", { count: 64 })), "64 times a day")
    assert.strictEqual(said(ClockMessages.text("perDay", { count: 1 })), "Once a day")
    assert.strictEqual(said(ClockMessages.text("missed", { count: 4 })), "4 missed")
    assert.strictEqual(
      said(ClockMessages.text("missed.capped", { count: 10_000 })),
      "10,000+ missed",
    )
  })
})

describe("lateText", () => {
  const dueAt = Date.UTC(2026, 11, 18, 9)
  it("says nothing on time", () => {
    assert.strictEqual(lateText({ dueAt, lateMinutes: 1, why: "onTime", run: true }), null)
  })

  it("says why it ran late, or why not at all", () => {
    const asleep = said(lateText({ dueAt, lateMinutes: 40, why: "asleep", run: true })) ?? ""
    assert.match(asleep, /^Your machine was asleep at .+\. Ran 40 minutes late$/)
    const off = said(lateText({ dueAt, lateMinutes: 14 * 60 + 5, why: "off", run: false })) ?? ""
    assert.match(off, /^Daive was off at .+, 14 hours ago: too late to run$/)
    assert.match(
      said(lateText({ dueAt, lateMinutes: 1, why: "off", run: true })) ?? "",
      /Ran 1 minute late$/,
    )
    assert.match(
      said(lateText({ dueAt, lateMinutes: 4 * 24 * 60, why: "off", run: false })) ?? "",
      /, 4 days ago: too late to run$/,
    )
  })
})
