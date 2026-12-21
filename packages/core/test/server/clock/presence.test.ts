import type { Span } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  presenceAfterLook,
  presenceWithin,
  SAME_SPAN_MS,
} from "../../../src/server/clock/domain/presence.ts"

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const T = Date.parse("2026-06-10T08:00:00Z")

describe("when Daive ran", () => {
  it("opens the first span with no reason before it, then extends it look by look", () => {
    const first = presenceAfterLook([], { now: T, before: null })
    assert.deepStrictEqual(first, { spans: [{ from: T, to: T, after: null }], opened: true })
    const second = presenceAfterLook(first.spans, { now: T + 30_000, before: T })
    assert.deepStrictEqual(second, {
      spans: [{ from: T, to: T + 30_000, after: null }],
      opened: false,
    })
    // Just under 90 s after the look before: the same span still.
    const third = presenceAfterLook(second.spans, {
      now: T + 30_000 + SAME_SPAN_MS - 1,
      before: T + 30_000,
    })
    assert.deepStrictEqual(third.spans, [
      { from: T, to: T + 30_000 + SAME_SPAN_MS - 1, after: null },
    ])
  })

  it("opens a new span: asleep in the same process, off after a start", () => {
    const kept: ReadonlyArray<Span> = [{ from: T, to: T + MINUTE, after: null }]
    // The process looked last a while ago: the machine slept.
    const slept = presenceAfterLook(kept, { now: T + 3 * MINUTE, before: T + MINUTE })
    assert.isTrue(slept.opened)
    assert.deepStrictEqual(slept.spans.at(-1), {
      from: T + 3 * MINUTE,
      to: T + 3 * MINUTE,
      after: "asleep",
    })
    // Exactly 90 s later is no longer the same span.
    const gap = presenceAfterLook(kept, { now: T + MINUTE + SAME_SPAN_MS, before: T + MINUTE })
    assert.strictEqual(gap.spans.at(-1)?.after, "asleep")
    // The first look of a process that just started: Daive was not running.
    const started = presenceAfterLook(kept, { now: T + 2 * MINUTE, before: null })
    assert.deepStrictEqual(started.spans.at(-1)?.after, "off")
    assert.strictEqual(started.spans.length, 2)
  })

  it("keeps 14 days and 500 spans at most, the newest", () => {
    const old: ReadonlyArray<Span> = [
      { from: T - 20 * DAY, to: T - 15 * DAY, after: null },
      { from: T - 14 * DAY + MINUTE, to: T - 13 * DAY, after: "off" },
    ]
    const kept = presenceAfterLook(old, { now: T, before: null }).spans
    assert.deepStrictEqual(
      kept.map((span) => span.from),
      [T - 14 * DAY + MINUTE, T],
    )
    const many: ReadonlyArray<Span> = Array.from({ length: 500 }, (_, i) => ({
      from: T - 500 * MINUTE + i * MINUTE,
      to: T - 500 * MINUTE + i * MINUTE + 1,
      after: "asleep" as const,
    }))
    const capped = presenceAfterLook(many, { now: T, before: T - 10 * MINUTE }).spans
    assert.strictEqual(capped.length, 500)
    assert.strictEqual(capped[0]?.from, T - 499 * MINUTE)
    assert.strictEqual(capped.at(-1)?.from, T)
  })

  it("reads the spans of the last days only", () => {
    const spans: ReadonlyArray<Span> = [
      { from: T - 10 * DAY, to: T - 9 * DAY, after: null },
      { from: T - 2 * DAY, to: T - DAY, after: "off" },
    ]
    assert.deepStrictEqual(presenceWithin(spans, 14, T), spans)
    assert.deepStrictEqual(presenceWithin(spans, 3, T), spans.slice(1))
  })
})
