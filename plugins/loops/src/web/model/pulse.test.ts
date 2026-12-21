import { assert, describe, it } from "@effect/vitest"
import {
  type Beat,
  emptyLoop,
  type LoopPlan,
  type LoopView,
  type Measure,
  type Nothing,
  type Round,
} from "../../shared/loop.ts"
import { parseUntil, type Until } from "../../shared/until.ts"
import {
  bestOf,
  columnsOf,
  curveOf,
  emptyCopyOf,
  endingOf,
  LIST_PAGE,
  listOf,
  liveOf,
  lookOf,
  movedColumn,
  PULSE_PAGE,
  valueText,
  whatOf,
} from "./pulse.ts"

const UNTIL = parseUntil("# failed = 0") as Until

const PLAN: LoopPlan = {
  goal: "Make the unit tests pass.",
  check: "sh check.sh",
  until: UNTIL,
  every: null,
  rounds: 20,
  hours: 8,
  dollars: 10,
}

const WATCH: LoopPlan = { ...PLAN, check: null, until: null }

const measure = (value: number | null, exit = 1): Measure => ({
  at: 0,
  ms: 10,
  exit,
  why: null,
  value,
})

const round = (n: number, over: Partial<Round> = {}): Round => ({
  _tag: "Round",
  n,
  session: n === 0 ? null : "s1",
  newTack: false,
  by: "loop",
  startedAt: n * 1_000,
  endedAt: n * 1_000 + 500,
  lateMs: 0,
  outcome: null,
  did: "",
  learned: "",
  outside: false,
  sleep: null,
  measure: null,
  mark: "same",
  usd: 0.5,
  error: null,
  waitedMs: 0,
  ...over,
})

const nothing = (from: number, to: number): Nothing => ({
  _tag: "Nothing",
  from,
  to,
  startedAt: from * 1_000,
  endedAt: to * 1_000 + 500,
  usd: 0.1,
  waitedMs: 0,
})

const viewOf = (beats: ReadonlyArray<Beat>, over: Partial<LoopView> = {}): LoopView => {
  const { tails: _tails, words: _words, ...view } = emptyLoop("run-1", 0)
  return { ...view, beats, ...over }
}

/** 14, 11, 11, 6, 3, then a round under way. */
const FOURTEEN_TO_THREE = [
  round(0, { measure: measure(14), mark: "start", usd: 0 }),
  round(1, { measure: measure(11), mark: "better" }),
  round(2, { measure: measure(11), mark: "same" }),
  round(3, { measure: measure(6), mark: "better" }),
  round(4, { measure: measure(3), mark: "better" }),
  round(5, { endedAt: null, mark: null, newTack: true }),
]

describe("the pulse", () => {
  it("has one column per beat, folded rounds in one, and a look for each", () => {
    const loop = viewOf([round(0, { mark: "start" }), nothing(1, 6), round(7, { mark: "did" })])
    const { columns, earlier } = columnsOf(loop)
    assert.strictEqual(earlier, 0)
    assert.deepStrictEqual(
      columns.map((column) => [column.key, column.from, column.to, column.look]),
      [
        ["r0", 0, 0, "start"],
        ["n1-6", 1, 6, "nothing"],
        ["r7", 7, 7, "did"],
      ],
    )
    assert.isNull(columns[1]?.round)
    assert.strictEqual(lookOf(round(5, { endedAt: null, newTack: true })), "newTack")
    assert.strictEqual(lookOf(round(5, { endedAt: null })), "working")
    assert.strictEqual(lookOf(round(5, { mark: null })), "same")
  })

  it("draws a curve with a gap where the number is unknown, down to the goal", () => {
    const loop = viewOf([
      ...FOURTEEN_TO_THREE.slice(0, 3),
      round(3, { measure: measure(null), mark: "same" }),
      round(4, { measure: null, mark: "waits", sleep: { deadline: 9_000, reason: "" } }),
      round(5, { measure: measure(3), mark: "better" }),
    ])
    const curve = curveOf(columnsOf(loop).columns, UNTIL)
    assert.deepStrictEqual(curve, {
      values: [14, 11, 11, null, null, 3],
      low: 0,
      high: 14,
      goal: 0,
    })
  })

  it("has no curve without a number to follow", () => {
    const loop = viewOf(FOURTEEN_TO_THREE)
    assert.isNull(curveOf(columnsOf(loop).columns, null))
    assert.isNull(curveOf(columnsOf(viewOf([round(0, { measure: measure(null) })])).columns, UNTIL))
  })

  it("shows the last 60 beats, and 60 more on demand", () => {
    const beats = Array.from({ length: 150 }, (_, n) => round(n, { measure: measure(150 - n) }))
    const loop = viewOf(beats)
    const first = columnsOf(loop)
    assert.strictEqual(first.columns.length, PULSE_PAGE)
    assert.strictEqual(first.earlier, 90)
    assert.strictEqual(first.columns[0]?.from, 90)
    assert.strictEqual(first.columns.at(-1)?.from, 149)
    const more = columnsOf(loop, PULSE_PAGE * 2)
    assert.strictEqual(more.earlier, 30)
    assert.strictEqual(columnsOf(loop, PULSE_PAGE * 3).earlier, 0)
    assert.strictEqual(columnsOf(loop, PULSE_PAGE * 3).columns.length, 150)
  })

  it("lists the latest rounds first, 20 at a time", () => {
    const beats = Array.from({ length: 30 }, (_, n) => round(n))
    const { rows, earlier } = listOf(viewOf(beats))
    assert.strictEqual(rows.length, LIST_PAGE)
    assert.strictEqual(earlier, 10)
    assert.strictEqual(rows[0]?.from, 29)
    assert.strictEqual(rows.at(-1)?.from, 10)
    assert.strictEqual(listOf(viewOf(beats), 40).rows.length, 30)
  })

  it("names the number and the best", () => {
    assert.strictEqual(whatOf(UNTIL), "failed")
    assert.strictEqual(whatOf(parseUntil("Test Files # failed = 0") as Until), "Test Files failed")
    assert.strictEqual(valueText(UNTIL, 3), "3 failed")
    assert.strictEqual(valueText(null, 3), "3")
    assert.deepStrictEqual(bestOf(viewOf(FOURTEEN_TO_THREE), UNTIL), { value: 3, n: 4 })
    assert.isNull(bestOf(viewOf(FOURTEEN_TO_THREE), null))
  })

  it("says what the loop does now", () => {
    assert.deepStrictEqual(liveOf(viewOf([])), { _tag: "Starting" })
    assert.deepStrictEqual(liveOf(viewOf(FOURTEEN_TO_THREE)), {
      _tag: "Working",
      n: 5,
      since: 5_000,
      newTack: true,
    })
    const resting = viewOf(FOURTEEN_TO_THREE.slice(0, 5), {
      resting: { since: 1, until: 60_000, why: "every" },
    })
    assert.deepStrictEqual(liveOf(resting), { _tag: "Resting", why: "every", until: 60_000 })
    const asking = viewOf(FOURTEEN_TO_THREE.slice(0, 5), {
      ask: { why: "stalled", detail: "", words: null, at: 1 },
    })
    assert.isNull(liveOf(asking))
    assert.isNull(liveOf(viewOf(FOURTEEN_TO_THREE.slice(0, 5))))
  })

  it("says how it ended", () => {
    const already = viewOf([round(0, { measure: measure(0, 0), mark: "done", usd: 0 })])
    assert.deepStrictEqual(endingOf(PLAN, already, "succeeded", 0), { _tag: "AlreadyGood" })

    const done = viewOf([
      ...FOURTEEN_TO_THREE.slice(0, 5),
      round(5, { measure: measure(0, 0), mark: "done" }),
    ])
    assert.deepStrictEqual(endingOf(PLAN, done, "succeeded", 10_000), {
      _tag: "Done",
      from: 14,
      to: 0,
      rounds: 5,
      ms: 3_000,
      usd: 2.5,
    })

    const watched = viewOf([
      round(0, { mark: "start", usd: 0 }),
      nothing(1, 6),
      round(7, { mark: "did" }),
    ])
    assert.deepStrictEqual(endingOf(WATCH, watched, "succeeded", 0), {
      _tag: "Watched",
      ms: 6_500,
      did: 1,
      rounds: 7,
    })

    const cut = viewOf(FOURTEEN_TO_THREE)
    assert.deepStrictEqual(endingOf(PLAN, cut, "interrupted", 0), { _tag: "Cut", n: 5 })
    assert.deepStrictEqual(endingOf(PLAN, cut, "cancelled", 0), { _tag: "Stopped", value: 3 })
    assert.isNull(endingOf(PLAN, cut, "running", 0))
  })

  it("tells a copy whose round 0 read nothing", () => {
    const empty = viewOf([round(0, { measure: measure(null), mark: "start" })])
    assert.isTrue(emptyCopyOf(PLAN, empty, true))
    assert.isFalse(emptyCopyOf(PLAN, empty, false))
    assert.isFalse(emptyCopyOf(WATCH, empty, true))
    assert.isFalse(emptyCopyOf(PLAN, viewOf(FOURTEEN_TO_THREE), true))
  })

  it("moves from column to column with the arrows, Home and End", () => {
    assert.strictEqual(movedColumn("ArrowLeft", 3, 10), 2)
    assert.strictEqual(movedColumn("ArrowLeft", 0, 10), 0)
    assert.strictEqual(movedColumn("ArrowRight", 9, 10), 9)
    assert.strictEqual(movedColumn("Home", 5, 10), 0)
    assert.strictEqual(movedColumn("End", 5, 10), 9)
    assert.isNull(movedColumn("Enter", 5, 10))
    assert.isNull(movedColumn("Home", 0, 0))
  })
})
