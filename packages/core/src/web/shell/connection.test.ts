import { assert, describe, it } from "@effect/vitest"
import { BANNER_DELAY_MS, connectionState, STALE_MS, showsLost } from "./connection.ts"

describe("the connection state", () => {
  it("is up while beats come, down once the last is stale", () => {
    assert.strictEqual(connectionState({ lastBeat: 1000, since: 0, now: 4000 }), "up")
    assert.strictEqual(
      connectionState({ lastBeat: 1000, since: 0, now: 1000 + STALE_MS + 1 }),
      "down",
    )
  })

  it("counts from when it started listening until the first beat", () => {
    assert.strictEqual(connectionState({ lastBeat: null, since: 0, now: 1000 }), "up")
    assert.strictEqual(connectionState({ lastBeat: null, since: 0, now: STALE_MS + 1 }), "down")
  })

  it("shows the banner only after the delay", () => {
    const down = 1000 + STALE_MS + 1
    assert.isFalse(showsLost({ lastBeat: 1000, since: 0, now: down }))
    assert.isTrue(showsLost({ lastBeat: 1000, since: 0, now: down + BANNER_DELAY_MS }))
  })
})
