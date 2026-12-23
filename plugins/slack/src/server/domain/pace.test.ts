import { describe, expect, it } from "@effect/vitest"
import { PER_MINUTE, turnOf } from "./pace.ts"

const NOW = 1_766_484_000_000

describe("the pace of the requests", () => {
  it("never lets more than its count leave in a minute, however many are asked at once", () => {
    let sent: ReadonlyArray<number> = []
    const left: Array<number> = []
    for (let n = 0; n < 200; n++) {
      const turn = turnOf(sent, NOW + n * 10)
      sent = turn.sent
      left.push(turn.at)
    }
    expect(left.slice(0, PER_MINUTE).every((at, n) => at === NOW + n * 10)).toBe(true)
    for (const at of left) {
      const within = left.filter((one) => one > at - 60_000 && one <= at)
      expect(within.length).toBeLessThanOrEqual(PER_MINUTE)
    }
  })

  it("lets one leave at once when the minute is past", () => {
    const sent = Array.from({ length: PER_MINUTE }, (_, n) => NOW + n)
    expect(turnOf(sent, NOW + 120_000)).toEqual({ at: NOW + 120_000, sent: [NOW + 120_000] })
  })
})
