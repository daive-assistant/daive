import { assert, describe, it } from "@effect/vitest"
import { Arbitrary, Schema } from "effect"
import { rankOf } from "./admit.ts"
import type { GateRun } from "./Queue.ts"
import { type MoveTo, placeOfNew, queuedRootsOf, ranksFor } from "./rank.ts"

const queued = (id: string, rank: number, more: Partial<GateRun> = {}): GateRun => ({
  id,
  parent: null,
  kind: "agent",
  subject: "agent:a",
  status: "queued",
  createdAt: 1_000,
  startedAt: null,
  updatedAt: 1_000,
  alone: false,
  claims: { folder: null, target: null, claude: false },
  hold: {
    since: 1_000,
    rank,
    notBefore: null,
    approval: false,
    tries: 0,
    note: null,
    changes: [],
  },
  ...more,
})

/** The queue's order once `ranks` are written. */
const orderAfter = (queue: ReadonlyArray<GateRun>, ranks: ReadonlyMap<string, number>) =>
  queue
    .map((run) => ({ id: run.id, rank: ranks.get(run.id) ?? rankOf(run) }))
    .sort((a, b) => a.rank - b.rank)
    .map((run) => run.id)

describe("placeOfNew", () => {
  const queue = [
    queued("m1", 1),
    queued("a1", 2, { alone: true }),
    queued("m2", 3),
    queued("a2", 4, { alone: true }),
  ]

  it("puts mine after my last, before what started alone after it", () => {
    assert.deepStrictEqual(placeOfNew(queue, false), { _tag: "After", run: "m2" })
  })

  it("puts mine first when only what starts alone waits", () => {
    assert.deepStrictEqual(placeOfNew([queued("a1", 1, { alone: true })], false), { _tag: "First" })
  })

  it("puts what starts alone at the end", () => {
    assert.deepStrictEqual(placeOfNew(queue, true), { _tag: "Last" })
  })
})

describe("ranksFor", () => {
  const queue = [queued("a", 10), queued("b", 20), queued("c", 30), queued("d", 40)]

  it("writes the moved runs alone, between their new neighbours", () => {
    const ranks = ranksFor(queue, ["d"], { _tag: "Before", run: "b" })
    assert.deepStrictEqual(ranks, new Map([["d", 15]]))
  })

  it("moves to the top and to the end", () => {
    const first = ranksFor(queue, ["c"], { _tag: "First" })
    assert.deepStrictEqual(orderAfter(queue, first ?? new Map()), ["c", "a", "b", "d"])
    const last = ranksFor(queue, ["a"], { _tag: "Last" })
    assert.deepStrictEqual(orderAfter(queue, last ?? new Map()), ["b", "c", "d", "a"])
  })

  it("moves a batch in its own order", () => {
    const ranks = ranksFor(queue, ["d", "b"], { _tag: "After", run: "c" })
    assert.deepStrictEqual(orderAfter(queue, ranks ?? new Map()), ["a", "c", "b", "d"])
    assert.deepStrictEqual([...(ranks?.keys() ?? [])], ["b", "d"])
  })

  it("refuses when the run it names left the queue", () => {
    assert.isNull(ranksFor(queue, ["a"], { _tag: "After", run: "gone" }))
  })

  it("changes nothing beside itself, nor for a run that is not queued", () => {
    assert.deepStrictEqual(ranksFor(queue, ["a"], { _tag: "Before", run: "a" }), new Map())
    assert.deepStrictEqual(ranksFor(queue, ["gone"], { _tag: "First" }), new Map())
  })

  it("numbers the whole queue again when no number is left between two", () => {
    const tight = [queued("a", 10), queued("b", 10 + 1e-7), queued("c", 11)]
    const ranks = ranksFor(tight, ["c"], { _tag: "After", run: "a" })
    assert.deepStrictEqual(
      ranks,
      new Map([
        ["a", 10],
        ["c", 11],
        ["b", 12],
      ]),
    )
  })

  it("numbers again when epoch ranks leave no number a double can tell", () => {
    const at = 1_766_000_000_000
    const tight = [queued("a", at), queued("b", at + 0.0002), queued("c", at + 1)]
    const ranks = ranksFor(tight, ["c"], { _tag: "Before", run: "b" }) ?? new Map()
    assert.deepStrictEqual(orderAfter(tight, ranks), ["a", "c", "b"])
    assert.strictEqual(new Set(ranks.values()).size, ranks.size)
  })

  const Moves = Arbitrary.schema(
    Schema.Struct({
      ranks: Schema.Array(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 3 }))),
      moved: Schema.Array(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 9 }))),
      to: Schema.Literals(["First", "Last", "Before", "After"]),
      beside: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 9 })),
    }),
  )

  it.prop(
    "the moved runs land where they were sent, in their order, the others kept in theirs",
    { move: Moves },
    ({ move }) => {
      // Epoch ranks, as `createdAt` gives them, each its own.
      let queue = move.ranks.map((rank, index) =>
        queued(`r${index}`, 1_766_000_000_000 + rank * 100 + index),
      )
      if (queue.length === 0) return
      // Other runs sent over and over beside the same one: the ranks get tight, the order stays.
      for (let time = 0; time < 60; time++) {
        const ids = [...new Set(move.moved.map((n) => queue[(n + time) % queue.length]?.id ?? ""))]
        const others = orderAfter(queue, new Map()).filter((id) => !ids.includes(id))
        const fixed = `r${move.beside % queue.length}`
        const beside = others.includes(fixed) ? fixed : others[0]
        const to: MoveTo =
          move.to === "First" || move.to === "Last" || beside === undefined
            ? { _tag: move.to === "Last" ? "Last" : "First" }
            : { _tag: move.to, run: beside }
        const ranks = ranksFor(queue, ids, to)
        assert.isNotNull(ranks)
        const before = orderAfter(queue, new Map())
        const after = orderAfter(queue, ranks ?? new Map())
        const movedInOrder = before.filter((id) => ids.includes(id))
        const at =
          to._tag === "First"
            ? 0
            : to._tag === "Last"
              ? others.length
              : others.indexOf(to.run) + (to._tag === "After" ? 1 : 0)
        assert.deepStrictEqual(after, [
          ...others.slice(0, at),
          ...movedInOrder,
          ...others.slice(at),
        ])
        queue = queue.map((run) => {
          const rank = ranks?.get(run.id)
          return rank === undefined || run.hold === null
            ? run
            : { ...run, hold: { ...run.hold, rank } }
        })
        assert.strictEqual(new Set(queue.map(rankOf)).size, queue.length)
      }
    },
    { arbitrary: { runs: 200 } },
  )
})

describe("queuedRootsOf", () => {
  it("keeps the queued roots by rank, an orphan step among them, not a step of a live run", () => {
    const runs = [
      queued("late", 5),
      queued("live", 0, { status: "running", hold: null }),
      queued("step", 1, { parent: "live" }),
      queued("orphan", 2, { parent: "ended" }),
      queued("first", 1),
    ]
    assert.deepStrictEqual(
      queuedRootsOf(runs).map((run) => run.id),
      ["first", "orphan", "late"],
    )
  })
})
