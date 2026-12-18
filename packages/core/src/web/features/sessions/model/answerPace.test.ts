import { describe, expect, it } from "vitest"
import { ANSWER_PAUSE_MS, isSettling } from "./answerPace.ts"

describe("the pace of answers", () => {
  it("holds the keys back for 300 ms after an answer, and never before the first", () => {
    expect(isSettling(null, 1_000)).toBe(false)
    expect(isSettling(1_000, 1_000)).toBe(true)
    expect(isSettling(1_000, 1_000 + ANSWER_PAUSE_MS - 1)).toBe(true)
    expect(isSettling(1_000, 1_000 + ANSWER_PAUSE_MS)).toBe(false)
  })
})
