import { AssistantText, SessionEntry, UserMessage } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { emptyThread, type HeldThread, threadAfter } from "./taskThread.ts"

const entry = (seq: number) =>
  new SessionEntry({ seq, at: 0, event: new AssistantText({ text: `line ${seq}` }) })

const entries = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, index) => entry(from + index))

const seqs = (held: HeldThread) => held.entries.map((one) => one.seq)

describe("threadAfter", () => {
  it("takes the first of a stream whole", () => {
    const held = threadAfter(emptyThread, { from: 0, earlier: 0, entries: entries(0, 3) })
    assert.deepStrictEqual(seqs(held), [0, 1, 2])
    assert.strictEqual(held.earlier, 0)
  })

  it("replaces the end from a `from` in the middle", () => {
    const held = threadAfter(
      { entries: entries(0, 4), earlier: 0 },
      { from: 2, earlier: 0, entries: [entry(20), entry(30), entry(40)] },
    )
    assert.deepStrictEqual(seqs(held), [0, 1, 20, 30, 40])
  })

  it("appends what follows the last entry held", () => {
    const held = threadAfter(
      { entries: entries(0, 2), earlier: 0 },
      { from: 2, earlier: 0, entries: [entry(2)] },
    )
    assert.deepStrictEqual(seqs(held), [0, 1, 2])
  })

  it("replaces everything with `from: 0`, even what was held before", () => {
    const held = threadAfter(
      { entries: entries(0, 5), earlier: 0 },
      { from: 0, earlier: 0, entries: [entry(9)] },
    )
    assert.deepStrictEqual(seqs(held), [9])
  })

  it("counts in absolute indexes once earlier entries are cut", () => {
    const first = threadAfter(emptyThread, {
      from: 1_204,
      earlier: 1_204,
      entries: [new SessionEntry({ seq: 1, at: 0, event: new UserMessage({ text: "Check" }) })],
    })
    assert.strictEqual(first.earlier, 1_204)
    const next = threadAfter(first, { from: 1_205, earlier: 1_204, entries: [entry(2)] })
    assert.deepStrictEqual(seqs(next), [1, 2])
    assert.strictEqual(next.earlier, 1_204)
  })

  it("lets go of what left the server's window", () => {
    const held = threadAfter(
      { entries: entries(0, 4), earlier: 10 },
      { from: 14, earlier: 12, entries: [entry(4)] },
    )
    assert.deepStrictEqual(seqs(held), [2, 3, 4])
    assert.strictEqual(held.earlier, 12)
  })

  it("starts again where a change leaves a gap", () => {
    const held = threadAfter(
      { entries: entries(0, 2), earlier: 0 },
      { from: 5, earlier: 0, entries: [entry(5)] },
    )
    assert.deepStrictEqual(seqs(held), [5])
    assert.strictEqual(held.earlier, 5)
  })
})
