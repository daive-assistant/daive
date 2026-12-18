import { assert, describe, it } from "@effect/vitest"
import { HEAVY, heavyRuns, heavySessions, heavyTranscript } from "../../src/server/index.ts"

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
