import { assert, describe, it } from "@effect/vitest"
import {
  HEAVY,
  heavyRuns,
  heavySessions,
  heavyTranscript,
  READY_DAY,
  READY_WAKES,
  readyPresence,
} from "../../src/server/index.ts"

describe("the long past of heavy", () => {
  it("writes exactly the entries asked, over the turns asked, each turn mine first", () => {
    for (const [entries, turns] of [
      [2000, 1],
      [2000, 80],
      [20, 2],
      [31, 4],
    ] as const) {
      const events = heavyTranscript(entries, turns, "t")
      assert.strictEqual(events.length, entries)
      assert.strictEqual(events.filter((event) => event._tag === "UserMessage").length, turns)
      assert.strictEqual(events[0]?._tag, "UserMessage")
      // Every call has its result, by its id.
      const uses = events.flatMap((event) => (event._tag === "ToolUse" ? [event.id] : []))
      const results = events.flatMap((event) => (event._tag === "ToolResult" ? [event.id] : []))
      assert.deepStrictEqual(results, uses)
      assert.strictEqual(new Set(uses).size, uses.length)
    }
  })

  it("holds two long conversations and the resting sessions, all at rest in api", () => {
    const sessions = heavySessions("/home/repos/api", 1_000_000)
    assert.strictEqual(sessions.length, 2 + HEAVY.resting)
    assert.strictEqual(new Set(sessions.map(({ session }) => session.id)).size, sessions.length)
    assert.isTrue(sessions.every(({ session }) => session.status === "idle"))
    assert.isTrue(sessions.every(({ session }) => session.workspace === "api"))
    assert.deepStrictEqual(
      sessions.slice(0, 2).map(({ transcript }) => transcript.length),
      [HEAVY.entries, HEAVY.entries],
    )
  })

  it("keeps finished runs, the newest first", () => {
    const runs = heavyRuns("/home/repos/api", 1_000_000_000)
    assert.strictEqual(runs.length, HEAVY.runs)
    assert.isTrue(runs.every((run) => ["succeeded", "failed", "cancelled"].includes(run.status)))
    assert.isTrue(
      runs.every((run, index) => index === 0 || (runs[index - 1]?.createdAt ?? 0) > run.createdAt),
    )
  })
})

describe("when Daive ran, as ready keeps it", () => {
  /** The wall time of `at` in Paris, `HH:MM`, and its weekday. */
  const wall = (at: number) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Paris",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(at)

  it("holds two weeks of weekdays, two of the last five started late", () => {
    // A Wednesday at 10:00 in Paris.
    const now = Date.parse("2026-12-16T09:00:00Z")
    const spans = readyPresence(now, "Europe/Paris")
    // Two weeks back, over by now: from Thursday the 3rd to yesterday, today not over yet.
    assert.strictEqual(spans.length, 9)
    assert.isTrue(spans.every((span) => span.from < span.to && span.to <= now))
    assert.isTrue(spans.every((span) => span.to >= now - 14 * 24 * 60 * 60 * 1000))
    assert.isTrue(spans.every((span) => !/^(Sat|Sun)/.test(wall(span.from))))
    assert.strictEqual(spans[0]?.after, null)
    assert.isTrue(spans.every((span) => wall(span.to).endsWith(READY_DAY.to)))
    const lastFive = spans.slice(-5)
    assert.deepStrictEqual(
      lastFive.map((span) => [wall(span.from).slice(-5), span.after]),
      [
        [READY_DAY.from, "asleep"],
        ["08:52", "off"],
        [READY_DAY.from, "asleep"],
        ["09:10", "asleep"],
        [READY_DAY.from, "asleep"],
      ],
    )
    assert.deepStrictEqual(
      READY_WAKES.map((wake) => [wake.at, wake.after]),
      [
        ["08:52", "off"],
        ["09:10", "asleep"],
      ],
    )
  })
})
