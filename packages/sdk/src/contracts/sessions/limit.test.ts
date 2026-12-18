import { assert, describe, it } from "@effect/vitest"
import { reachedOf } from "./limit.ts"
import type { TurnPause } from "./Session.ts"

const pause = (until: number, window: TurnPause["window"] = "session"): TurnPause => ({
  window,
  model: window === "model" ? "Opus" : null,
  since: 1,
  until,
  refusals: 1,
})
const paused = (until: number, window: TurnPause["window"] = "session") =>
  ({ status: "running", pause: pause(until, window) }) as const

describe("reachedOf", () => {
  it("is null when no turn waits for the limit", () => {
    assert.isNull(reachedOf([], 10))
    assert.isNull(reachedOf([{ status: "running" }, { status: "idle", pause: null }], 10))
  })

  it("is the latest reset of the paused turns, and how many", () => {
    assert.deepStrictEqual(reachedOf([paused(50), paused(80), { status: "running" }], 10), {
      until: 80,
      paused: 2,
    })
  })

  it("leaves out a model's week and a reset that is behind", () => {
    assert.isNull(reachedOf([paused(80, "model")], 10))
    assert.isNull(reachedOf([paused(10), paused(5)], 10))
    assert.deepStrictEqual(reachedOf([paused(80, "model"), paused(40, "week")], 10), {
      until: 40,
      paused: 1,
    })
  })

  it("does not count a pause the session no longer holds under way", () => {
    assert.isNull(reachedOf([{ status: "idle", pause: pause(80) }], 10))
  })
})
