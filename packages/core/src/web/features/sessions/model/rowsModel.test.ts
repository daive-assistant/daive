import {
  AssistantText,
  AssistantThinking,
  PermissionAsked,
  type SessionEvent,
  SessionNotice,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { GROUP_FROM, itemsOf } from "./conversationModel.ts"
import {
  LANDING_MS,
  placeOf,
  ROWS_SHOWN,
  ROWS_STEP,
  type Row,
  type RowsOptions,
  rowsOf,
  runKeysOf,
  type Shown,
  showEarlier,
  shownParts,
  shownRows,
  showStart,
  type Writing,
  writingOf,
} from "./rowsModel.ts"
import { entries, request } from "./testing.ts"
import { type Turn, turnsOf } from "./turnsModel.ts"

const use = (id: string, tool = "Read", input: unknown = { file_path: `/work/api/${id}.ts` }) =>
  new ToolUse({ id, tool, input })
const ok = (id: string, text = "") => new ToolResult({ id, isError: false, text })
const end = new TurnFinished({ error: null, costUsd: 0, durationMs: 1 })

const OPTIONS: RowsOptions = {
  standsAlone: () => false,
  isOpen: (_key, byDefault) => byDefault,
  writing: null,
  from: Number.POSITIVE_INFINITY,
  hit: null,
}

/** The turns of a conversation, none under way. */
const turns = (...events: ReadonlyArray<SessionEvent>) =>
  turnsOf(itemsOf(entries(...events)), { underWay: false, cut: false })

const lastTurn = (...events: ReadonlyArray<SessionEvent>): Turn => {
  const turn = turns(...events).at(-1)
  if (turn === undefined) throw new Error("no turn")
  return turn
}

const keys = (rows: ReadonlyArray<Row>) => rows.map((row) => row.key)

describe("rowsOf", () => {
  it(`puts a header before ${GROUP_FROM} calls in a row or more, its calls after it while open`, () => {
    const turn = lastTurn(
      new UserMessage({ text: "go" }),
      use("a"),
      ok("a"),
      use("b"),
      new ToolResult({ id: "b", isError: true, text: "no" }),
      use("c"),
      new AssistantText({ text: "done" }),
    )
    const closed = rowsOf(turn, OPTIONS)
    assert.deepStrictEqual(keys(closed), ["1", "run-2", "answer-turn-1-0"])
    const header = closed[1]
    assert.isTrue(header?.kind === "run" && header.calls.length === 3 && header.failed === 1)
    assert.isTrue(header?.kind === "run" && header.running?.use.id === "c" && !header.open)
    const open = rowsOf(turn, { ...OPTIONS, isOpen: () => true })
    assert.deepStrictEqual(keys(open), [
      "1",
      "run-2",
      "call-2",
      "call-4",
      "call-6",
      "answer-turn-1-0",
    ])
    assert.isTrue(open[2]?.kind === "call" && open[2].run === "run-2")
  })

  it("opens a run while one of its calls runs, and the run of the search hit", () => {
    const turn = lastTurn(new UserMessage({ text: "go" }), use("a"), use("b"), use("c"))
    assert.isTrue(rowsOf(turn, { ...OPTIONS, from: 0 })[1]?.kind === "run")
    assert.lengthOf(rowsOf(turn, { ...OPTIONS, from: 0 }), 5)
    assert.lengthOf(rowsOf(turn, OPTIONS), 2)
    assert.lengthOf(rowsOf(turn, { ...OPTIONS, hit: 3 }), 5)
    assert.lengthOf(rowsOf(turn, { ...OPTIONS, from: 0, isOpen: () => false }), 2)
  })

  it("shows fewer calls one by one, on the keys they keep in a group", () => {
    const two = lastTurn(new UserMessage({ text: "go" }), use("a"), use("b"))
    const shown = rowsOf(two, OPTIONS)
    assert.deepStrictEqual(keys(shown), ["1", "call-2", "call-3"])
    assert.isTrue(shown[1]?.kind === "call" && shown[1].run === null)
    const three = lastTurn(new UserMessage({ text: "go" }), use("a"), use("b"), use("c"))
    assert.deepStrictEqual(keys(rowsOf(three, { ...OPTIONS, from: 0 }, shown)), [
      "1",
      "run-2",
      "call-2",
      "call-3",
      "call-4",
    ])
  })

  it("keeps a call whose request waits, and a question, out of any group", () => {
    const turn = lastTurn(
      use("a"),
      use("b"),
      use("p", "Bash", { command: "rm -rf dist" }),
      new PermissionAsked({ request: request("p") }),
      use("c"),
      use("q", "AskUserQuestion", { questions: [] }),
      use("d"),
    )
    assert.deepStrictEqual(keys(rowsOf(turn, OPTIONS)), [
      "call-1",
      "call-2",
      "3",
      "call-5",
      "6",
      "call-7",
    ])
  })

  it("keeps the plan's updates, the subagents and a call a plugin shows open on their own line", () => {
    const turn = lastTurn(
      use("t", "TodoWrite", { todos: [] }),
      use("a"),
      use("b"),
      use("c"),
      use("s", "Task", { description: "Find callers" }),
      use("p", "agent_propose_agent", {}),
      use("d"),
    )
    assert.deepStrictEqual(keys(rowsOf(turn, OPTIONS)), ["1", "run-2", "5", "call-6", "call-7"])
    assert.deepStrictEqual(
      keys(
        rowsOf(turn, {
          ...OPTIONS,
          standsAlone: (call) => call.use.tool === "agent_propose_agent",
        }),
      ),
      ["1", "run-2", "5", "6", "call-7"],
    )
    assert.deepStrictEqual(
      runKeysOf(turn.answer, () => false),
      ["run-2"],
    )
  })

  it("keeps a launch Claude drafted on its own line once answered: its runs show under it", () => {
    const launch = "mcp__daive__core_launch"
    const turn = lastTurn(
      use("a"),
      use("b"),
      use("l", launch, { action: "script:summarize", why: "Sum it up." }),
      ok("l", "{}"),
      use("c"),
      use("d"),
      use("e"),
    )
    const rows = rowsOf(turn, OPTIONS)
    assert.deepStrictEqual(keys(rows), ["call-1", "call-2", "3", "run-5"])
    const own = rows.find((row) => row.key === "3")
    assert.isTrue(own?.kind === "item" && own.item.kind === "tool" && own.item.use.tool === launch)
  })

  it("keeps the call that started a task on its own line, among calls that group", () => {
    const turn = lastTurn(
      new UserMessage({ text: "go" }),
      use("a"),
      use("b"),
      use("w", "Bash", { command: "pnpm test --watch", run_in_background: true }),
      use("c"),
      use("d"),
      use("e"),
    )
    const tasks = new Set(["w"])
    const standsAlone = (call: { readonly use: ToolUse }) => tasks.has(call.use.id)
    // Without its task, it is one of five calls in a row; with it, it cuts them in two.
    assert.deepStrictEqual(keys(rowsOf(turn, OPTIONS)), ["1", "run-2"])
    assert.deepStrictEqual(keys(rowsOf(turn, { ...OPTIONS, standsAlone })), [
      "1",
      "call-2",
      "call-3",
      "4",
      "run-5",
    ])
    assert.deepStrictEqual(runKeysOf(turn.answer, standsAlone), ["run-5"])
  })

  it("ranks the blocks of text and thinking, whatever comes between", () => {
    const turn = lastTurn(
      new UserMessage({ text: "go" }),
      new AssistantThinking({ text: "hmm" }),
      new SessionNotice({ level: "info", text: { literal: "note" } }),
      new AssistantText({ text: "yes" }),
      end,
    )
    assert.deepStrictEqual(keys(rowsOf(turn, OPTIONS)), [
      "1",
      "answer-turn-1-0",
      "3",
      "answer-turn-1-1",
      "5",
    ])
  })

  it("draws the block being written last, on the key it keeps once landed", () => {
    const writing = { turn: "turn-1", rank: 0, block: "text", cut: false } as const
    const before = rowsOf(lastTurn(new UserMessage({ text: "go" })), { ...OPTIONS, writing })
    assert.deepStrictEqual(keys(before), ["1", "answer-turn-1-0"])
    const written = before[1]
    assert.isTrue(
      written?.kind === "answer" && written.landed === null && written.writing === writing,
    )
    const after = rowsOf(
      lastTurn(new UserMessage({ text: "go" }), new AssistantText({ text: "Hello" })),
      OPTIONS,
      before,
    )
    assert.deepStrictEqual(keys(after), ["1", "answer-turn-1-0"])
    assert.isTrue(after[1]?.kind === "answer" && after[1].landed?.text === "Hello")
  })

  it("gives back the rows that did not change, and `before` when none did", () => {
    const events = [new UserMessage({ text: "go" }), use("a"), new AssistantText({ text: "x" })]
    const all = itemsOf(entries(...events, use("b")))
    const first = turnsOf(all.slice(0, 3), { underWay: true, cut: false })
    const second = turnsOf(all, { underWay: true, cut: false }, first)
    const [one] = first
    const [two] = second
    if (one === undefined || two === undefined) return assert.fail("no turn")
    const before = rowsOf(one, OPTIONS)
    const after = rowsOf(two, OPTIONS, before)
    assert.notStrictEqual(after, before)
    assert.strictEqual(after[0], before[0])
    assert.strictEqual(after[1], before[1])
    assert.strictEqual(after[2], before[2])
    assert.strictEqual(rowsOf(two, OPTIONS, after), after)
  })
})

describe("writingOf", () => {
  const draft = (text: string, block: "text" | "thinking" = "text") => ({ block, text, at: 0 })
  const asked = turns(new UserMessage({ text: "go" }))

  it("puts a new block in the last turn, at the rank after its blocks", () => {
    const writing = writingOf(null, draft("Hel"), asked, 10)
    assert.deepStrictEqual(writing, {
      turn: "turn-1",
      rank: 0,
      block: "text",
      text: "Hel",
      at: 10,
      cut: false,
    })
    const after = turns(new UserMessage({ text: "go" }), new AssistantThinking({ text: "hmm" }))
    assert.strictEqual(writingOf(null, draft("Hel"), after, 10)?.rank, 1)
  })

  it("keeps the turn and the rank of a block that grows, whatever comes between", () => {
    const first = writingOf(null, draft("Hel"), asked, 10)
    const between = turns(
      new UserMessage({ text: "go" }),
      new SessionNotice({ level: "info", text: { literal: "note" } }),
      new UserMessage({ text: "! ls" }),
    )
    const grown = writingOf(first, draft("Hello"), between, 20)
    assert.deepStrictEqual(grown, { ...first, text: "Hello", at: 20 } as Writing)
    assert.strictEqual(writingOf(grown, draft("Hello"), between, 30), grown)
  })

  it("leaves the row to the entry once it landed", () => {
    const writing = writingOf(null, draft("Hel"), asked, 10)
    const landed = turns(new UserMessage({ text: "go" }), new AssistantText({ text: "Hello" }))
    assert.isNull(writingOf(writing, draft("Hello"), landed, 20))
    assert.isNull(writingOf(null, draft("Hello"), landed, 20))
    assert.isNull(writingOf(writing, null, landed, 20))
  })

  it(`keeps the last text ${LANDING_MS} ms once the draft went before its entry`, () => {
    const writing = writingOf(null, draft("Hello"), asked, 10)
    assert.strictEqual(writingOf(writing, null, asked, 10 + LANDING_MS - 1), writing)
    assert.isNull(writingOf(writing, null, asked, 10 + LANDING_MS))
    assert.isNull(writingOf(null, null, asked, 0))
    assert.isNull(writingOf(null, draft("  "), asked, 0))
  })

  it("shows a new block that starts like one of a past answer", () => {
    const again = turns(
      new AssistantText({ text: "Hello" }),
      end,
      new UserMessage({ text: "again" }),
    )
    assert.strictEqual(writingOf(null, draft("Hel"), again, 0)?.turn, "turn-3")
  })

  it("matches a thinking draft against thinking only", () => {
    const said = turns(new UserMessage({ text: "go" }), new AssistantText({ text: "Hello" }))
    assert.strictEqual(writingOf(null, draft("Hel", "thinking"), said, 0)?.rank, 1)
  })

  it("puts a block that starts before the last one landed after it", () => {
    const first = writingOf(null, draft("Thinking", "thinking"), asked, 0)
    assert.strictEqual(writingOf(first, draft("Hel"), asked, 1)?.rank, 1)
  })

  it("moves its place only when it moves", () => {
    const writing = writingOf(null, draft("Hel"), asked, 10)
    const place = placeOf(writing, null)
    assert.strictEqual(placeOf(writingOf(writing, draft("Hello"), asked, 20), place), place)
    assert.isNull(placeOf(null, place))
  })
})

describe("writingOf, once I stopped it", () => {
  const draft = (text: string) => ({ block: "text" as const, text, at: 0 })
  const stopped = new TurnFinished({ error: null, costUsd: 0, durationMs: 1, stopped: true })
  const asked = turns(new UserMessage({ text: "go" }))
  const cutShort = turns(new UserMessage({ text: "go" }), stopped)

  it(`keeps the last text, cut, when my stop came within ${LANDING_MS} ms`, () => {
    const writing = writingOf(null, draft("Half a sen"), asked, 10)
    const cut = writingOf(writing, null, cutShort, 20)
    assert.deepStrictEqual(cut, { ...writing, cut: true } as Writing)
    // It stays, however long, until my next message.
    assert.strictEqual(writingOf(cut, null, cutShort, 10_000), cut)
    const mine = turns(new UserMessage({ text: "go" }), stopped, new UserMessage({ text: "next" }))
    assert.isNull(writingOf(cut, null, mine, 10_001))
  })

  it("lets the text go when the answer ended by itself, or the stop came too late", () => {
    const writing = writingOf(null, draft("Hello"), asked, 10)
    const ended = turns(new UserMessage({ text: "go" }), end)
    assert.strictEqual(writingOf(writing, null, ended, 20), writing)
    assert.isNull(writingOf(writing, null, cutShort, 10 + LANDING_MS))
  })

  it("draws what I stopped before the end of its answer, on the key it was written on", () => {
    const turn = lastTurn(new UserMessage({ text: "go" }), use("a"), ok("a"), stopped)
    const writing = { turn: turn.key, rank: 0, block: "text" as const, cut: true }
    assert.deepStrictEqual(keys(rowsOf(turn, { ...OPTIONS, writing })), [
      "1",
      "call-2",
      `answer-${turn.key}-0`,
      "4",
    ])
  })
})

describe("shownRows", () => {
  /** `count` rows of a turn, at seq 1 to `count`. */
  const rowsOfCount = (count: number): ReadonlyArray<Row> =>
    Array.from({ length: count }, (_, index) => ({
      kind: "item" as const,
      key: `${index + 1}` as const,
      item: {
        kind: "notice" as const,
        seq: index + 1,
        level: "info" as const,
        text: { literal: "" },
      },
    }))
  const drawnCount = (rows: ReadonlyArray<Row>, shown: ReadonlyArray<Shown>) =>
    shownParts(rows, shown).reduce((sum, part) => sum + part.rows.length, 0)
  const hiddenFirst = (rows: ReadonlyArray<Row>, shown: ReadonlyArray<Shown>) =>
    shownParts(rows, shown)[0]?.hidden ?? 0

  it(`draws a turn of ${ROWS_SHOWN} rows or fewer whole, and the same slices while nothing moves`, () => {
    const rows = rowsOfCount(ROWS_SHOWN)
    const shown = shownRows(rows, { atBottom: true, before: [], wanted: null })
    assert.strictEqual(drawnCount(rows, shown), ROWS_SHOWN)
    assert.strictEqual(shownRows(rows, { atBottom: true, before: shown, wanted: null }), shown)
  })

  it("draws a turn that fits whole, even with the slices of when it was long", () => {
    const shown = shownRows(rowsOfCount(2000), { atBottom: false, before: [], wanted: null })
    const folded = rowsOfCount(ROWS_SHOWN)
    const whole = shownRows(folded, { atBottom: false, before: shown, wanted: null })
    assert.strictEqual(drawnCount(folded, whole), ROWS_SHOWN)
  })

  it(`draws the last ${ROWS_SHOWN} rows of a long turn, and counts those above`, () => {
    const rows = rowsOfCount(2000)
    const shown = shownRows(rows, { atBottom: true, before: [], wanted: null })
    assert.strictEqual(drawnCount(rows, shown), ROWS_SHOWN)
    assert.strictEqual(hiddenFirst(rows, shown), 2000 - ROWS_SHOWN)
  })

  it(`moves the end on by ${ROWS_STEP} while I follow it, never while I read above`, () => {
    let rows = rowsOfCount(2000)
    let shown = shownRows(rows, { atBottom: true, before: [], wanted: null })
    rows = rowsOfCount(2000 + ROWS_STEP - 1)
    shown = shownRows(rows, { atBottom: true, before: shown, wanted: null })
    assert.strictEqual(drawnCount(rows, shown), ROWS_SHOWN + ROWS_STEP - 1)
    rows = rowsOfCount(2000 + ROWS_STEP)
    const followed = shownRows(rows, { atBottom: true, before: shown, wanted: null })
    assert.strictEqual(drawnCount(rows, followed), ROWS_SHOWN)
    const read = shownRows(rows, { atBottom: false, before: shown, wanted: null })
    assert.strictEqual(drawnCount(rows, read), ROWS_SHOWN + ROWS_STEP)
  })

  it(`shows ${ROWS_SHOWN} earlier rows, and the start, kept as the end moves on`, () => {
    const rows = rowsOfCount(2000)
    const shown = shownRows(rows, { atBottom: false, before: [], wanted: null })
    const earlier = showEarlier(rows, shown, 0)
    assert.strictEqual(drawnCount(rows, earlier), 2 * ROWS_SHOWN)
    assert.strictEqual(hiddenFirst(rows, earlier), 2000 - 2 * ROWS_SHOWN)
    const start = showStart(rows, earlier)
    assert.strictEqual(hiddenFirst(rows, start), 0)
    assert.strictEqual(drawnCount(rows, start), 3 * ROWS_SHOWN)
    const parts = shownParts(rows, start)
    assert.strictEqual(parts[1]?.hidden, 2000 - 3 * ROWS_SHOWN)
    // The end moves on: what I asked for above stays.
    const more = rowsOfCount(2000 + 2 * ROWS_STEP)
    const after = shownRows(more, { atBottom: true, before: start, wanted: null })
    assert.strictEqual(hiddenFirst(more, after), 0)
    assert.isAtLeast(drawnCount(more, after), 3 * ROWS_SHOWN)
  })

  it("draws the slice of the entry I searched or was sent to, and keeps it", () => {
    const rows = rowsOfCount(2000)
    const shown = shownRows(rows, { atBottom: true, before: [], wanted: 500 })
    const parts = shownParts(rows, shown)
    assert.isTrue(parts[0]?.rows.some((row) => row.key === "500"))
    assert.strictEqual(drawnCount(rows, shown), 2 * ROWS_SHOWN)
    const kept = shownRows(rows, { atBottom: true, before: shown, wanted: null })
    assert.strictEqual(kept, shown)
  })
})
