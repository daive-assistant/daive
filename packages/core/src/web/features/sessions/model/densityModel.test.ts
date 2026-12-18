import {
  AssistantText,
  AssistantThinking,
  PermissionAsked,
  type SessionEvent,
  TaskEnded,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { itemsOf, type ToolItem } from "./conversationModel.ts"
import {
  callOpenIn,
  DEFAULT_DENSITIES,
  type Density,
  nextDensity,
  readDensities,
  readRowOf,
  rowHolding,
  thinkingOpenIn,
  writeDensities,
} from "./densityModel.ts"
import { type Row, type RowsOptions, rowsOf } from "./rowsModel.ts"
import { entries, request } from "./testing.ts"
import { type Turn, turnsOf } from "./turnsModel.ts"

const use = (id: string, tool = "Read", input: unknown = { file_path: `/work/api/${id}.ts` }) =>
  new ToolUse({ id, tool, input })
const ok = (id: string) => new ToolResult({ id, isError: false, text: "" })
const failed = (id: string) => new ToolResult({ id, isError: true, text: "no" })
const end = new TurnFinished({ error: null, costUsd: 0, durationMs: 1 })

const OPTIONS: RowsOptions = {
  standsAlone: () => false,
  isOpen: (_key, byDefault) => byDefault,
  writing: null,
  from: Number.POSITIVE_INFINITY,
  hit: null,
}

const lastTurn = (...events: ReadonlyArray<SessionEvent>): Turn => {
  const turn = turnsOf(itemsOf(entries(...events)), { underWay: false, cut: false }).at(-1)
  if (turn === undefined) throw new Error("no turn")
  return turn
}

const keys = (rows: ReadonlyArray<Row>) => rows.map((row) => row.key)

const DENSITIES: ReadonlyArray<Density> = ["summary", "normal", "everything"]

describe("readDensities", () => {
  it("reads what it wrote, and anything else as the defaults", () => {
    const chosen = { page: "everything", small: "normal" } as const
    assert.deepStrictEqual(readDensities(writeDensities(chosen)), chosen)
    assert.deepStrictEqual(readDensities(null), DEFAULT_DENSITIES)
    assert.deepStrictEqual(DEFAULT_DENSITIES, { page: "normal", small: "summary" })
    for (const raw of [
      "",
      "{",
      "null",
      "[]",
      '"normal"',
      '{"version":2,"page":"normal","small":"summary"}',
      '{"version":1,"page":"all","small":"summary"}',
      '{"version":1,"page":"normal"}',
    ]) {
      assert.deepStrictEqual(readDensities(raw), DEFAULT_DENSITIES, raw)
    }
  })
})

describe("nextDensity", () => {
  it("goes Summary, Normal, Everything, and back", () => {
    assert.strictEqual(nextDensity("summary"), "normal")
    assert.strictEqual(nextDensity("normal"), "everything")
    assert.strictEqual(nextDensity("everything"), "summary")
  })
})

describe("what a density opens by default", () => {
  it("opens shells, edits and thinking in Everything alone", () => {
    for (const tool of ["Bash", "Edit", "Write", "MultiEdit", "NotebookEdit"]) {
      assert.isTrue(callOpenIn("everything", tool), tool)
      assert.isFalse(callOpenIn("normal", tool), tool)
      assert.isFalse(callOpenIn("summary", tool), tool)
    }
    assert.isFalse(callOpenIn("everything", "Read"))
    assert.deepStrictEqual(DENSITIES.map(thinkingOpenIn), [false, false, true])
  })
})

describe("rowsOf by density", () => {
  it("keeps a command of the background between two Reads alone, in every density", () => {
    const turn = lastTurn(
      new UserMessage({ text: "go" }),
      use("a"),
      ok("a"),
      use("w", "Bash", { command: "pnpm test --watch", run_in_background: true }),
      ok("w"),
      use("b"),
      ok("b"),
      new AssistantText({ text: "Running." }),
    )
    const standsAlone = (call: ToolItem) => call.use.id === "w"
    const started = (rows: ReadonlyArray<Row>) =>
      rows.filter((row) => row.kind === "item" && row.item.kind === "tool")
    for (const density of DENSITIES) {
      const rows = rowsOf(turn, { ...OPTIONS, density, standsAlone })
      const alone = started(rows)
      assert.lengthOf(alone, 1, density)
      assert.isTrue(
        alone[0]?.kind === "item" && alone[0].item.kind === "tool" && alone[0].item.use.id === "w",
        density,
      )
    }
    assert.deepStrictEqual(keys(rowsOf(turn, { ...OPTIONS, density: "summary", standsAlone })), [
      "1",
      "steps-2",
      "4",
      "steps-6",
      "answer-turn-1-0",
    ])
  })

  it("folds what Summary does not keep under its steps, and keeps the rest", () => {
    const turn = lastTurn(
      new UserMessage({ text: "go" }), // 1
      new AssistantText({ text: "I look." }), // 2
      use("a"), // 3
      ok("a"),
      new AssistantThinking({ text: "hmm" }), // 5
      use("b"), // 6
      ok("b"),
      use("x", "Bash", { command: "false" }), // 8
      failed("x"),
      use("s", "Agent", { description: "Find the senders" }), // 10
      use("c"), // 11
      ok("c"),
      new TaskEnded({
        task: "t1",
        run: null,
        toolUse: "s",
        kind: "agent",
        label: "Find the senders",
        state: "done",
        cause: null,
        summary: null,
        durationMs: 1_000,
      }), // 13
      new AssistantText({ text: "Middle." }), // 14
      use("p", "Bash", { command: "rm -rf dist" }), // 15
      new PermissionAsked({ request: request("p") }), // 16
      new AssistantText({ text: "Done." }), // 17
      end, // 18
    )
    const rows = rowsOf(turn, { ...OPTIONS, density: "summary" })
    assert.deepStrictEqual(keys(rows), [
      "1",
      "steps-2",
      "8",
      "10",
      "steps-11",
      "13",
      "steps-14",
      "15",
      "answer-turn-1-3",
      "18",
    ])
    const steps = rows.filter((row) => row.kind === "steps")
    // Thinking is folded with its steps, never counted.
    assert.deepStrictEqual(
      steps.map((row) => (row.kind === "steps" ? row.count : 0)),
      [3, 1, 1],
    )
    assert.isTrue(steps[0]?.kind === "steps" && steps[0].items.length === 4)
  })

  it("draws a turn that holds the search hit in Normal", () => {
    const turn = lastTurn(
      new UserMessage({ text: "go" }),
      new AssistantText({ text: "I look." }),
      use("a"),
      ok("a"),
      new AssistantText({ text: "Done." }),
    )
    assert.deepStrictEqual(keys(rowsOf(turn, { ...OPTIONS, density: "summary", hit: 2 })), [
      "1",
      "answer-turn-1-0",
      "call-3",
      "answer-turn-1-1",
    ])
    assert.deepStrictEqual(keys(rowsOf(turn, { ...OPTIONS, density: "summary" })), [
      "1",
      "steps-2",
      "answer-turn-1-1",
    ])
  })

  it("shows what is being written in Summary, the text before it folded, and hides thinking", () => {
    const turn = lastTurn(
      new UserMessage({ text: "go" }),
      new AssistantText({ text: "I look." }),
      use("a"),
      ok("a"),
    )
    const text = { turn: "turn-1", rank: 1, block: "text", cut: false } as const
    assert.deepStrictEqual(keys(rowsOf(turn, { ...OPTIONS, density: "summary", writing: text })), [
      "1",
      "steps-2",
      "answer-turn-1-1",
    ])
    const thinking = { ...text, block: "thinking" } as const
    assert.deepStrictEqual(
      keys(rowsOf(turn, { ...OPTIONS, density: "summary", writing: thinking })),
      ["1", "answer-turn-1-0", "steps-3"],
    )
  })

  it("forms no group in Everything: each call on its own line, on its key", () => {
    const turn = lastTurn(
      new UserMessage({ text: "go" }),
      use("a"),
      ok("a"),
      use("b"),
      ok("b"),
      use("c"),
      ok("c"),
    )
    assert.deepStrictEqual(keys(rowsOf(turn, OPTIONS)), ["1", "run-2"])
    const rows = rowsOf(turn, { ...OPTIONS, density: "everything" })
    assert.deepStrictEqual(keys(rows), ["1", "call-2", "call-4", "call-6"])
    assert.isTrue(rows.every((row) => row.kind !== "call" || row.run === null))
  })

  it("gives back the same rows while nothing changed", () => {
    const turn = lastTurn(
      new UserMessage({ text: "go" }),
      new AssistantText({ text: "I look." }),
      use("a"),
      ok("a"),
      new AssistantText({ text: "Done." }),
    )
    const options = { ...OPTIONS, density: "summary" } as const
    const before = rowsOf(turn, options)
    assert.strictEqual(rowsOf(turn, options, before), before)
  })
})

describe("the row I read, kept when the density changes", () => {
  const rows = [
    { first: 1, last: 1, top: 0, bottom: 40 },
    { first: 2, last: 5, top: 40, bottom: 60 },
    { first: 6, last: 6, top: 60, bottom: 200 },
    { first: 6.5, last: null, top: 200, bottom: 240 },
  ]

  it("reads the first row whose bottom is under the top of the view", () => {
    assert.strictEqual(readRowOf(rows, 0), 0)
    assert.strictEqual(readRowOf(rows, 40), 1)
    assert.strictEqual(readRowOf(rows, 100), 2)
    assert.strictEqual(readRowOf(rows, 400), -1)
  })

  it("finds the row that holds an entry, else the one it folded into", () => {
    assert.strictEqual(rowHolding(rows, 1), 0)
    assert.strictEqual(rowHolding(rows, 3), 1)
    assert.strictEqual(rowHolding(rows, 6), 2)
    assert.strictEqual(rowHolding(rows, 9), 3)
    assert.strictEqual(rowHolding(rows, 0), -1)
    const folded = [
      { first: 1, last: 1 },
      { first: 4, last: 4 },
    ]
    assert.strictEqual(rowHolding(folded, 3), 0)
  })
})
