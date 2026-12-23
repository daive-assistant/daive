import { assert, describe, it } from "@effect/vitest"
import {
  afterEnding,
  ENDS_MAX,
  type Ending,
  NO_TRIES,
  RETRY_LAST_MS,
  reopens,
  retryAfter,
  STEADY_MS,
  type Tries,
} from "../../../src/server/store/domain/channel.ts"

const LOST: Ending = { _tag: "Failed", reason: "lost" }
const ENDED: Ending = { _tag: "Ended" }

/** Without chance: the waits as they are doubled. */
const at = (now: number, openedAt: number | null = null) => ({ openedAt, at: now, chance: 0 })

/** The wait each of `endings` leaves before the next try, one after the other, never steady. */
const waitsOf = (endings: ReadonlyArray<Ending>, tries: Tries = NO_TRIES) => {
  let held = tries
  return endings.map((ending, i) => {
    const after = afterEnding(held, ending, at(i))
    held = after.tries
    return after.next._tag === "At" ? after.next.at - i : after.next._tag
  })
}

describe("a channel that failed", () => {
  it("waits a second, then twice as long each time, 5 minutes at most", () => {
    assert.deepStrictEqual(waitsOf(new Array(11).fill(LOST)), [
      1_000,
      2_000,
      4_000,
      8_000,
      16_000,
      32_000,
      64_000,
      128_000,
      256_000,
      RETRY_LAST_MS,
      RETRY_LAST_MS,
    ])
  })

  it("comes back a little sooner by chance, never by more than a fifth", () => {
    assert.strictEqual(retryAfter(3, 1), 3_200)
    assert.strictEqual(retryAfter(3, 0.5), 3_600)
    assert.strictEqual(retryAfter(2_000, 0), RETRY_LAST_MS)
  })

  it("starts over from a second once a connection held for a minute, not before", () => {
    const tries: Tries = { failures: 6, ends: [] }
    const after = (openedAt: number) => afterEnding(tries, LOST, at(STEADY_MS, openedAt))
    assert.deepStrictEqual(after(0), {
      tries: { failures: 1, ends: [] },
      next: { _tag: "At", at: STEADY_MS + 1_000, state: "lost" },
    })
    assert.strictEqual(after(1).tries.failures, 7)
  })

  it("is not tried again once refused, nor while it is not set up", () => {
    for (const reason of ["refused", "notSetUp"] as const) {
      assert.deepStrictEqual(
        afterEnding({ failures: 4, ends: [1] }, { _tag: "Failed", reason }, at(5)),
        { tries: NO_TRIES, next: { _tag: "Held", state: reason } },
      )
    }
  })

  it("waits as long as its service asked, which doubles nothing", () => {
    const limited: Ending = { _tag: "Failed", reason: "limited", retryAfterMs: 90_000 }
    assert.deepStrictEqual(afterEnding({ failures: 2, ends: [] }, limited, at(10)), {
      tries: { failures: 2, ends: [] },
      next: { _tag: "At", at: 90_010, state: "limited" },
    })
    // Without an hour, it is spaced as a failure.
    assert.deepStrictEqual(
      waitsOf([limited, { _tag: "Failed", reason: "limited" }]),
      [90_000, 1_000],
    )
  })
})

describe("a channel asked to come back", () => {
  it("opens again at once, until 5 ends within a minute count as failures", () => {
    assert.deepStrictEqual(waitsOf(new Array(ENDS_MAX + 2).fill(ENDED)), [
      "Now",
      "Now",
      "Now",
      "Now",
      1_000,
      2_000,
      4_000,
    ])
  })

  it("forgets the ends older than a minute", () => {
    let tries: Tries = NO_TRIES
    for (let i = 0; i < 3 * ENDS_MAX; i++) {
      const now = i * 15_000
      const after = afterEnding(tries, ENDED, at(now, now - 10_000))
      assert.strictEqual(after.next._tag, "Now", String(i))
      tries = after.tries
    }
  })
})

describe("a channel told to open again", () => {
  const NOW = 1_000

  it("does, whatever it stands as, when I ask or when its settings change", () => {
    for (const why of ["asked", "changed"] as const) {
      for (const state of ["open", "refused", "notSetUp", "limited", "lost"] as const) {
        assert.isTrue(reopens(why, { state, nextAt: null }, NOW))
      }
    }
  })

  it("does after a sleep, unless its service refused it or asked to wait until later", () => {
    const slept = (
      state: "open" | "shared" | "lost" | "connecting" | "refused" | "limited" | "notSetUp",
      nextAt: number | null = null,
    ) => reopens("slept", { state, nextAt }, NOW)
    assert.isTrue(slept("open"))
    assert.isTrue(slept("shared"))
    assert.isTrue(slept("connecting"))
    assert.isTrue(slept("lost", NOW + 60_000))
    assert.isFalse(slept("refused"))
    assert.isFalse(slept("notSetUp"))
    assert.isFalse(slept("limited", NOW + 1))
    assert.isTrue(slept("limited", NOW))
  })
})
