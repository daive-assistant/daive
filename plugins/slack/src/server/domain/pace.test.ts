import { describe, expect, it } from "@effect/vitest"
import { BACKGROUND_PER_MINUTE, PER_MINUTE, turnOf } from "./pace.ts"

const NOW = 1_766_484_000_000

describe("the pace of the requests", () => {
  it("never lets more than its count leave in a minute, however many are asked at once", () => {
    let sent: ReadonlyArray<number> = []
    let now = NOW
    const left: Array<number> = []
    while (left.length < 200) {
      const turn = turnOf(sent, now)
      // One that waits asks again by then.
      if (turn.at > now) now = turn.at
      else {
        sent = turn.sent
        left.push(now)
        now += 10
      }
    }
    expect(left.slice(0, PER_MINUTE).every((at, n) => at === NOW + n * 10)).toBe(true)
    for (const at of left) {
      const within = left.filter((one) => one > at - 60_000 && one <= at)
      expect(within.length).toBeLessThanOrEqual(PER_MINUTE)
    }
  })

  it("leaves turns to what I ask for, once Daive took all of its own", () => {
    const sent = Array.from({ length: BACKGROUND_PER_MINUTE }, (_, n) => NOW + n)
    const now = NOW + 1_000
    expect(turnOf(sent, now, BACKGROUND_PER_MINUTE).at).toBe(NOW + 60_000)
    expect(turnOf(sent, now).at).toBe(now)
  })

  it("lets one leave at once when the minute is past", () => {
    const sent = Array.from({ length: PER_MINUTE }, (_, n) => NOW + n)
    expect(turnOf(sent, NOW + 120_000)).toEqual({ at: NOW + 120_000, sent: [NOW + 120_000] })
  })
})
