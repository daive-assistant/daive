import { assert, describe, it } from "@effect/vitest"
import { QuotaWindow } from "../sessions/Quota.ts"
import { QUOTA_FRESH_MS, type QuotaReading, quotaLimitsOf } from "./quotaLimits.ts"

const NOW = 100_000_000
const MINUTE = 60_000

const window = (kind: QuotaWindow["kind"], utilization: number, resetsAt: number | null) =>
  new QuotaWindow({ kind, model: kind === "model" ? "Fable" : null, utilization, resetsAt })

const reading = (windows: ReadonlyArray<QuotaWindow>, readAt = NOW - MINUTE): QuotaReading => ({
  windows,
  readAt,
})

const NOTHING = { quotaUntil: null, quotaYield: null }

describe("what the quota says to the gate", () => {
  it("yields from the share I set, at the window's reset", () => {
    const at84 = reading([window("session", 84, NOW + 70 * MINUTE), window("week", 38, NOW + 9e8)])
    assert.deepStrictEqual(quotaLimitsOf(at84, null, 80, NOW), {
      quotaUntil: null,
      quotaYield: { until: NOW + 70 * MINUTE, window: "session", utilization: 84 },
    })
    // Exactly at the share, yes; under it, no.
    assert.isNotNull(
      quotaLimitsOf(reading([window("session", 80, NOW + MINUTE)]), null, 80, NOW).quotaYield,
    )
    assert.deepStrictEqual(
      quotaLimitsOf(reading([window("session", 79, NOW + MINUTE)]), null, 80, NOW),
      NOTHING,
    )
  })

  it("never yields at 100, and tells reached from the windows at 100 and the sessions' pauses", () => {
    const full = reading([window("session", 100, NOW + 30 * MINUTE), window("week", 90, NOW + 9e8)])
    assert.deepStrictEqual(quotaLimitsOf(full, null, 100, NOW), {
      quotaUntil: NOW + 30 * MINUTE,
      quotaYield: null,
    })
    assert.deepStrictEqual(quotaLimitsOf(null, { until: NOW + 5 * MINUTE }, 100, NOW), {
      quotaUntil: NOW + 5 * MINUTE,
      quotaYield: null,
    })
    // The latest of the two; a pause already over counts for nothing.
    assert.strictEqual(
      quotaLimitsOf(full, { until: NOW + 50 * MINUTE }, 80, NOW).quotaUntil,
      NOW + 50 * MINUTE,
    )
    assert.strictEqual(quotaLimitsOf(null, { until: NOW - 1 }, 80, NOW).quotaUntil, null)
  })

  it("holds the latest reset among the windows that pass the share", () => {
    const both = reading([
      window("session", 90, NOW + MINUTE),
      window("week", 85, NOW + 5 * MINUTE),
    ])
    assert.deepStrictEqual(quotaLimitsOf(both, null, 80, NOW).quotaYield, {
      until: NOW + 5 * MINUTE,
      window: "week",
      utilization: 85,
    })
  })

  it("lets everything go when it does not know", () => {
    const old = reading([window("session", 95, NOW + MINUTE)], NOW - QUOTA_FRESH_MS - 1)
    assert.deepStrictEqual(quotaLimitsOf(null, null, 80, NOW), NOTHING)
    assert.deepStrictEqual(quotaLimitsOf(old, null, 80, NOW), NOTHING)
    // Exactly ten minutes old still counts.
    assert.isNotNull(
      quotaLimitsOf(
        reading([window("session", 95, NOW + MINUTE)], NOW - QUOTA_FRESH_MS),
        null,
        80,
        NOW,
      ).quotaYield,
    )
    // No reset time, one already past, a model's own window.
    assert.deepStrictEqual(
      quotaLimitsOf(reading([window("session", 95, null)]), null, 80, NOW),
      NOTHING,
    )
    assert.deepStrictEqual(
      quotaLimitsOf(reading([window("week", 95, NOW)]), null, 80, NOW),
      NOTHING,
    )
    assert.deepStrictEqual(
      quotaLimitsOf(reading([window("model", 100, NOW + MINUTE)]), null, 80, NOW),
      NOTHING,
    )
  })
})
