import { AttentionItem, literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  hourglassOf,
  iconLabelOf,
  noticeHasLine,
  RING_REDRAW,
  RING_WINDOW,
  redrawDelayOf,
  ringStepsOf,
} from "./signals.ts"

const MINUTE = 60_000
const now = 1_000_000

const line = (id: string, href: string) =>
  new AttentionItem({
    id,
    group: "review",
    tier: "review",
    source: { _tag: "Session", id },
    title: literal(id),
    context: null,
    why: literal("waits"),
    since: 0,
    expiresAt: null,
    snoozedUntil: null,
    href,
    done: null,
  })

describe("the hourglass", () => {
  it("says the number, and 9+ beyond nine", () => {
    assert.strictEqual(iconLabelOf(1), "1")
    assert.strictEqual(iconLabelOf(9), "9")
    assert.strictEqual(iconLabelOf(10), "9+")
    assert.strictEqual(iconLabelOf(240), "9+")
  })

  it("has a full ring at ten minutes or more, an empty one at the stop, by twentieths", () => {
    assert.strictEqual(ringStepsOf(now + RING_WINDOW, now), 20)
    assert.strictEqual(ringStepsOf(now + 3 * RING_WINDOW, now), 20)
    assert.strictEqual(ringStepsOf(now + 3 * MINUTE, now), 6)
    assert.strictEqual(ringStepsOf(now + 1, now), 1)
    assert.strictEqual(ringStepsOf(now, now), 0)
    assert.strictEqual(ringStepsOf(now - MINUTE, now), 0)
  })

  it("has no ring when nothing expires, and goes down with the time", () => {
    assert.isNull(ringStepsOf(null, now))
    const steps = [9, 7, 5, 3, 1].map((minutes) => ringStepsOf(now + minutes * MINUTE, now) ?? -1)
    assert.deepStrictEqual(
      steps,
      steps.toSorted((a, b) => b - a),
    )
  })

  it("is the mark at rest, the number and the ring when something waits", () => {
    assert.isNull(hourglassOf(null, null, now))
    assert.isNull(hourglassOf(0, null, now))
    assert.deepStrictEqual(hourglassOf(7, now + 3 * MINUTE, now), { label: "7", steps: 6 })
    assert.deepStrictEqual(hourglassOf(12, null, now), { label: "9+", steps: null })
  })

  it("draws again every 15 seconds within ten minutes, when it comes within before that", () => {
    assert.isNull(redrawDelayOf(null, now))
    assert.isNull(redrawDelayOf(now - 1, now))
    assert.strictEqual(redrawDelayOf(now + 3 * MINUTE, now), RING_REDRAW)
    assert.strictEqual(redrawDelayOf(now + RING_WINDOW + 5_000, now), 5_000)
    assert.isAtMost(redrawDelayOf(now + 24 * 60 * MINUTE, now) ?? Infinity, MINUTE)
  })
})

describe("noticeHasLine", () => {
  const notice = (id: string, href: string | null, source = "core") => ({ id, source, href })

  it("is a core notice that is a line, or whose line leads to the same place", () => {
    const items = [line("notice:a", "/sessions/a"), line("request:b:r", "/sessions/b?request=r")]
    assert.isTrue(noticeHasLine(items, notice("a", "/sessions/a")))
    assert.isTrue(noticeHasLine(items, notice("n9", "/sessions/b?request=r")))
    assert.isFalse(noticeHasLine(items, notice("c", "/sessions/c")))
    assert.isFalse(noticeHasLine(items, notice("d", null)))
  })

  it("is never a plugin's", () => {
    assert.isFalse(noticeHasLine([line("notice:a", "/p/x")], notice("a", "/p/x", "gitlab")))
  })
})
