import { AssistantText, type SessionEvent, type SessionTaskThread } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { nextThread, type SentThread } from "../../../../src/server/sessions/domain/taskThread.ts"

const said = (...texts: ReadonlyArray<string>): ReadonlyArray<SessionEvent> =>
  texts.map((text) => new AssistantText({ text }))

const many = (count: number, prefix = "line") =>
  said(...Array.from({ length: count }, (_, index) => `${prefix} ${index}`))

/** What a reader holds once it applied `thread`: entries from `from` on replaced. */
const applied = (held: ReadonlyArray<string>, thread: SessionTaskThread) => [
  ...held.slice(0, thread.from),
  ...thread.entries.map((entry) => (entry.event as AssistantText).text),
]

/** Reads `reads` one after the other, as a reader that applies each thread sent. */
const readAll = (reads: ReadonlyArray<ReadonlyArray<SessionEvent>>, limit?: number) => {
  let sent: SentThread | null = null
  let held: ReadonlyArray<string> = []
  const threads: Array<SessionTaskThread | null> = []
  for (const [at, read] of reads.entries()) {
    const next = nextThread(sent, read, at, limit)
    sent = next.sent
    threads.push(next.thread)
    if (next.thread !== null) held = applied(held, next.thread)
  }
  return { threads, held }
}

describe("the thread of a subagent", () => {
  it("sends the whole of it first, rebuilt and numbered by its place", () => {
    const { thread } = nextThread(null, said("asked", "did"), 7)
    assert.deepStrictEqual([thread?.from, thread?.earlier], [0, 0])
    assert.deepStrictEqual(
      thread?.entries.map((entry) => [entry.seq, entry.at, entry.rebuilt]),
      [
        [1, 7, true],
        [2, 7, true],
      ],
    )
  })

  it("sends an empty one first when nothing is kept yet", () => {
    const { thread } = nextThread(null, [], 0)
    assert.deepStrictEqual(thread, { from: 0, earlier: 0, entries: [] })
  })

  it("sends nothing when nothing changed, then only what came", () => {
    const { threads, held } = readAll([said("a"), said("a"), said("a", "b", "c")])
    assert.strictEqual(threads[1], null)
    assert.deepStrictEqual(
      threads[2]?.entries.map((entry) => entry.seq),
      [2, 3],
    )
    assert.strictEqual(threads[2]?.from, 1)
    assert.deepStrictEqual(held, ["a", "b", "c"])
  })

  it("sends from the first entry that changed, and keeps when it first sent the others", () => {
    let sent = nextThread(null, said("a", "b", "c"), 1).sent
    const next = nextThread(sent, said("a", "B", "c", "d"), 2)
    assert.strictEqual(next.thread?.from, 1)
    assert.deepStrictEqual(
      next.sent.entries.map((entry) => entry.at),
      [1, 2, 2, 2],
    )
    sent = next.sent
    // Shorter: what is gone is replaced by nothing.
    const shorter = nextThread(sent, said("a"), 3)
    assert.deepStrictEqual([shorter.thread?.from, shorter.thread?.entries.length], [1, 0])
  })

  it("keeps the last 2 000 entries and counts those before them, by absolute index", () => {
    const { threads, held } = readAll([many(1_990), many(2_005), many(2_010)])
    assert.deepStrictEqual([threads[0]?.from, threads[0]?.earlier], [0, 0])
    // The window slid: only the end is sent, numbered where it stands in the whole thread.
    assert.deepStrictEqual([threads[1]?.from, threads[1]?.earlier], [1_990, 5])
    assert.deepStrictEqual(
      threads[1]?.entries.map((entry) => entry.seq),
      Array.from({ length: 15 }, (_, index) => 1_991 + index),
    )
    assert.deepStrictEqual([threads[2]?.from, threads[2]?.earlier], [2_005, 10])
    assert.strictEqual(threads[2]?.entries.length, 5)
    assert.deepStrictEqual(
      held.slice(10),
      many(2_010)
        .slice(10)
        .map((event) => (event as AssistantText).text),
    )
  })

  it("sends the whole window again when it grew past what was sent at once", () => {
    const { threads } = readAll([many(3, "a"), many(5_000, "b")], 2_000)
    assert.deepStrictEqual([threads[1]?.from, threads[1]?.earlier], [3_000, 3_000])
    assert.strictEqual(threads[1]?.entries.length, 2_000)
  })
})
