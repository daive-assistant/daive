import { AttentionItem, type AttentionSource, literal } from "@daive/sdk/contracts"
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

const line = (id: string, href: string, source: AttentionSource = { _tag: "Session", id }) =>
  new AttentionItem({
    id,
    group: "review",
    tier: "review",
    source,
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
  const notice = (id: string, href: string | null, source = "core", key: string | null = null) => ({
    id,
    source,
    href,
    key,
  })
  const none = { runOfSession: () => null, parentOf: () => null }
  // The agent run r1 opened the session s1; its step r2 opened s2.
  const lookup = {
    runOfSession: (session: string) => ({ s1: "r1", s2: "r2" })[session] ?? null,
    parentOf: (run: string) => ({ r2: "r1" })[run] ?? null,
  }

  it("is a core notice that is a line, or whose line leads to the same place", () => {
    const items = [line("notice:a", "/sessions/a"), line("request:b:r", "/sessions/b?request=r")]
    assert.isTrue(noticeHasLine(items, notice("a", "/sessions/a"), none))
    assert.isTrue(noticeHasLine(items, notice("n9", "/sessions/b?request=r"), none))
    assert.isFalse(noticeHasLine(items, notice("c", "/sessions/c"), none))
    assert.isFalse(noticeHasLine(items, notice("d", null), none))
  })

  it("is a run's notice when a line belongs to that run: a request of its session, a step's wait", () => {
    const waiting = notice("n1", "/runs/r1", "core", "run:r1")
    const request = line("request:s1:q", "/sessions/s1?request=q", {
      _tag: "Request",
      session: "s1",
      request: "q",
    })
    assert.isTrue(noticeHasLine([request], waiting, lookup))
    const stepRequest = line("request:s2:q", "/sessions/s2?request=q", {
      _tag: "Request",
      session: "s2",
      request: "q",
    })
    assert.isTrue(noticeHasLine([stepRequest], waiting, lookup))
    const stepWait = line("run:r2:w", "/runs/r2", { _tag: "Run", id: "r2", wait: "w" })
    assert.isTrue(noticeHasLine([stepWait], waiting, lookup))
    assert.isFalse(noticeHasLine([request], notice("n2", "/runs/r9", "core", "run:r9"), lookup))
    assert.isFalse(noticeHasLine([request], waiting, none))
  })

  it("is never a plugin's", () => {
    assert.isFalse(noticeHasLine([line("notice:a", "/p/x")], notice("a", "/p/x", "gitlab"), none))
  })
})
