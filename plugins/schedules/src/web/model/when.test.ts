import type { When } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { amountsOf, cardOf, intervalOf, minutesOf, WHEN_CARDS, whenOfCard } from "./when.ts"

const NOW = Date.parse("2026-12-22T10:00:00Z")
const FRIDAY: When = { _tag: "Days", days: ["fri"], at: ["17:00"] }

describe("the cards of a moment", () => {
  it("gives a moment of the card I pick, whatever was there", () => {
    for (const card of WHEN_CARDS) expect(cardOf(whenOfCard(card, FRIDAY, NOW))).toBe(card)
  })

  it("keeps the time from one card to the next", () => {
    const daily = whenOfCard("daily", FRIDAY, NOW)
    expect(daily).toMatchObject({ _tag: "Days", at: ["17:00"] })
    expect(whenOfCard("some", daily, NOW)).toMatchObject({
      days: ["mon", "tue", "wed", "thu", "fri"],
      at: ["17:00"],
    })
    expect(whenOfCard("some", FRIDAY, NOW)).toEqual(FRIDAY)
  })

  it("says an interval in the unit that says it whole, among those offered", () => {
    expect(intervalOf(120)).toEqual({ unit: "hours", amount: 2 })
    expect(intervalOf(90)).toEqual({ unit: "minutes", amount: 90 })
    expect(minutesOf(intervalOf(90))).toBe(90)
    expect(amountsOf({ unit: "minutes", amount: 25 })).toContain(25)
  })
})
