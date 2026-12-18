import { assert, describe, it } from "@effect/vitest"
import {
  afterFailure,
  afterSuccess,
  DEFAULT_EVERY_MS,
  delayAfter,
  IDLE_EVERY_MS,
  INITIAL_CADENCE,
  intervalsOf,
  MAX_BACKOFF_MS,
  nextReadAfterLimit,
  nextReadAt,
  PRESENCE_TTL_MS,
  paceOf,
  REBUILD_EVERY_MS,
  rebuildDueAt,
  WARM_EVERY_MS,
} from "../../../src/server/store/domain/cadence.ts"

const MINUTE = 60_000

describe("cadence", () => {
  it("reads every interval while reads succeed", () => {
    assert.strictEqual(DEFAULT_EVERY_MS, MINUTE)
    assert.strictEqual(delayAfter(MINUTE, 0), MINUTE)
  })

  it("doubles the interval after each failure in a row, up to 30 min", () => {
    assert.deepStrictEqual(
      [1, 2, 3, 4, 5, 6, 40].map((failures) => delayAfter(MINUTE, failures)),
      [2, 4, 8, 16, 30, 30, 30].map((minutes) => minutes * MINUTE),
    )
    assert.strictEqual(MAX_BACKOFF_MS, 30 * MINUTE)
  })

  it("never waits less than an instance asks, even past the cap", () => {
    assert.strictEqual(delayAfter(45 * MINUTE, 3), 45 * MINUTE)
    assert.strictEqual(delayAfter(0, 0), 1)
  })

  it("keeps the first failure's time, and forgets it all after a success", () => {
    const once = afterFailure(INITIAL_CADENCE, 1000)
    const twice = afterFailure(once, 5000)
    assert.deepStrictEqual(twice, { failures: 2, failingSince: 1000, readAt: null })
    assert.strictEqual(nextReadAt(twice, MINUTE, 5000), 5000 + 4 * MINUTE)
    const back = afterSuccess(twice, 9000)
    assert.deepStrictEqual(back, { failures: 0, failingSince: null, readAt: 9000 })
    assert.strictEqual(nextReadAt(back, MINUTE, 9000), 9000 + MINUTE)
  })

  it("keeps the last good read through failures", () => {
    const read = afterSuccess(INITIAL_CADENCE, 100)
    assert.strictEqual(afterFailure(read, 200).readAt, 100)
  })

  it("is hot while a page is shown, warm while pages are only open, idle otherwise", () => {
    const now = 10 * MINUTE
    assert.strictEqual(paceOf([], now), "idle")
    assert.strictEqual(paceOf([{ presence: "hidden", at: now }], now), "warm")
    assert.strictEqual(
      paceOf(
        [
          { presence: "hidden", at: now },
          { presence: "visible", at: now - MINUTE },
        ],
        now,
      ),
      "hot",
    )
  })

  it("forgets a page that has not spoken for longer than its lease", () => {
    const now = 10 * MINUTE
    assert.strictEqual(paceOf([{ presence: "visible", at: now - PRESENCE_TTL_MS }], now), "hot")
    assert.strictEqual(
      paceOf([{ presence: "visible", at: now - PRESENCE_TTL_MS - 1 }], now),
      "idle",
    )
    assert.strictEqual(
      paceOf(
        [
          { presence: "visible", at: now - PRESENCE_TTL_MS - 1 },
          { presence: "hidden", at: now },
        ],
        now,
      ),
      "warm",
    )
  })

  it("reads every 1, 3 and 10 min by default, and as an instance asks", () => {
    assert.deepStrictEqual(intervalsOf(), {
      hot: DEFAULT_EVERY_MS,
      warm: WARM_EVERY_MS,
      idle: IDLE_EVERY_MS,
    })
    assert.deepStrictEqual(intervalsOf(5 * MINUTE), {
      hot: 5 * MINUTE,
      warm: 5 * MINUTE,
      idle: 10 * MINUTE,
    })
    assert.deepStrictEqual(intervalsOf(30_000), {
      hot: 30_000,
      warm: 3 * MINUTE,
      idle: 10 * MINUTE,
    })
  })

  it("never slows down an instance slower than the idle pace", () => {
    assert.deepStrictEqual(intervalsOf(30 * MINUTE), {
      hot: 30 * MINUTE,
      warm: 30 * MINUTE,
      idle: 30 * MINUTE,
    })
  })

  it("places the next read after a limit at what the service asked, never doubled", () => {
    assert.strictEqual(nextReadAfterLimit(MINUTE, 120_000, 1_000), 1_000 + 120_000)
    assert.strictEqual(nextReadAfterLimit(10 * MINUTE, 120_000, 1_000), 1_000 + 10 * MINUTE)
    assert.strictEqual(nextReadAfterLimit(MINUTE, 3_600_000, 0), 3_600_000)
  })

  it("rebuilds a store at once the first time a plugin asks, then later each time", () => {
    assert.strictEqual(rebuildDueAt(0, null), 0)
    assert.strictEqual(rebuildDueAt(1, 1_000), 1_000 + REBUILD_EVERY_MS)
    assert.strictEqual(rebuildDueAt(2, 1_000), 1_000 + 2 * REBUILD_EVERY_MS)
    assert.strictEqual(rebuildDueAt(3, 1_000), 1_000 + 4 * REBUILD_EVERY_MS)
    assert.strictEqual(rebuildDueAt(40, 1_000), 1_000 + MAX_BACKOFF_MS)
  })
})
