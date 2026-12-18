import { assert, describe, it } from "@effect/vitest"
import { countdownNextDrawOf, countdownTextOf } from "./Countdown.tsx"

const MIN = 60_000

describe("countdownTextOf", () => {
  it("says seconds under two minutes, minutes, hours, then days", () => {
    assert.deepStrictEqual(countdownTextOf(45_000, 0), {
      key: "core.sdk.countdown.seconds",
      params: { seconds: 45 },
    })
    assert.deepStrictEqual(countdownTextOf(33 * MIN, 0), {
      key: "core.sdk.countdown.minutes",
      params: { minutes: 33 },
    })
    assert.deepStrictEqual(countdownTextOf(125 * MIN, 0), {
      key: "core.sdk.countdown.hours",
      params: { hours: 2, minutes: 5 },
    })
    assert.deepStrictEqual(countdownTextOf(3 * 24 * 60 * MIN, 0), {
      key: "core.sdk.countdown.days",
      params: { days: 3 },
    })
  })

  it("rounds up, and says now once the moment came", () => {
    assert.deepStrictEqual(countdownTextOf(32 * MIN + 1, 0), {
      key: "core.sdk.countdown.minutes",
      params: { minutes: 33 },
    })
    assert.deepStrictEqual(countdownTextOf(10, 10), { key: "core.sdk.countdown.now" })
  })
})

describe("countdownNextDrawOf", () => {
  it("draws again when the minute changes, every second under two minutes, never after", () => {
    assert.strictEqual(countdownNextDrawOf(33 * MIN, 0), MIN)
    assert.strictEqual(countdownNextDrawOf(32 * MIN + 500, 0), 500)
    assert.strictEqual(countdownNextDrawOf(2 * MIN + 30_000, 0), 30_000)
    assert.strictEqual(countdownNextDrawOf(90_500, 0), 500)
    assert.strictEqual(countdownNextDrawOf(5, 5), null)
  })
})
