import {
  AssistantText,
  commandMessageOf,
  PermissionAnswered,
  PermissionAsked,
  PermissionRequest,
  SessionNotice,
  SleepCancelled,
  ToolResult,
  ToolUse,
  TurnFinished,
  turnsOfEntries,
  UserMessage,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { itemsOf } from "./conversationModel.ts"
import { entries } from "./testing.ts"
import {
  fullTurns,
  matchRangesOf,
  searchable,
  searchTurns,
  stepHit,
  turnsOf,
  turnToJump,
} from "./turnsModel.ts"

const edit = (id: string, path: string) =>
  new ToolUse({ id, tool: "Edit", input: { file_path: path, old_string: "a", new_string: "b" } })
const end = (costUsd: number | null, error: string | null = null) =>
  new TurnFinished({ error, costUsd, durationMs: 1000 })

const conversation = itemsOf(
  entries(
    new AssistantText({ text: "Hello" }),
    new UserMessage({ text: "\n  Fix the rounding\nthanks" }),
    edit("e1", "/work/api/a.ts"),
    edit("e2", "/work/api/a.ts"),
    new ToolUse({ id: "w", tool: "Write", input: { file_path: "/work/api/b.ts", content: "" } }),
    new ToolResult({ id: "w", isError: false, text: "Café written" }),
    end(0.25),
    new UserMessage({ text: "Run the tests" }),
    new ToolUse({ id: "b", tool: "Bash", input: { command: "pnpm vitest run" } }),
    end(0.1, "exit 1"),
    new UserMessage({ text: "   " }),
  ),
)

describe("turnsOf", () => {
  it("starts a turn at each message of mine, what came first in a turn of its own", () => {
    const turns = turnsOf(conversation, { underWay: false, cut: false })
    assert.deepStrictEqual(
      turns.map((turn) => [turn.number, turn.firstLine, turn.answer.length]),
      [
        [1, null, 1],
        [2, "Fix the rounding", 4],
        [3, "Run the tests", 2],
        [4, "", 0],
      ],
    )
    // The key holds whatever comes after.
    assert.strictEqual(turns[1]?.key, "turn-2")
  })

  it("counts distinct edited files and sums its cost", () => {
    const [, second, third] = turnsOf(conversation, { underWay: false, cut: false })
    assert.strictEqual(second?.edits, 2)
    assert.strictEqual(second?.cost, 0.25)
    assert.strictEqual(third?.edits, 0)
    assert.isNull(turnsOf(conversation, { underWay: false, cut: false })[0]?.cost)
  })

  it("tells how each turn went: failed, running while under way, unfinished once cut", () => {
    const status = (last: { underWay: boolean; cut: boolean }) =>
      turnsOf(conversation, last).map((turn) => turn.status)
    assert.deepStrictEqual(status({ underWay: false, cut: false }), [
      "done",
      "done",
      "failed",
      "done",
    ])
    assert.strictEqual(status({ underWay: true, cut: false })[3], "running")
    assert.strictEqual(status({ underWay: false, cut: true })[3], "unfinished")
    // Under way but waiting for Claude's usage limit: not a spinner.
    assert.strictEqual(
      turnsOf(conversation, { underWay: true, paused: true, cut: false })[3]?.status,
      "paused",
    )
    assert.deepStrictEqual(turnsOf([], { underWay: false, cut: false }), [])
  })

  it("numbers each item's turn as the SDK counts a conversation's entries", () => {
    const asked = (id: string) =>
      new PermissionAsked({
        request: new PermissionRequest({
          id,
          tool: "Bash",
          input: {},
          title: null,
          reason: null,
          preview: null,
        }),
      })
    const conversation = entries(
      new ToolResult({ id: "x", isError: false, text: "nothing to answer" }),
      new AssistantText({ text: "Hello" }),
      new UserMessage({ text: "Fix the rounding" }),
      edit("e1", "/work/api/a.ts"),
      asked("e1"),
      new PermissionAnswered({ requestId: "e1", allowed: true }),
      new ToolResult({ id: "e1", isError: false, text: "ok" }),
      edit("e1", "/work/api/a.ts"),
      end(0.25),
      new UserMessage({ text: "<local-command-caveat>For Claude.</local-command-caveat>" }),
      new UserMessage({ text: "<bash-input>ls</bash-input>" }),
      new UserMessage({ text: "<bash-stdout>a.ts</bash-stdout><bash-stderr></bash-stderr>" }),
      asked("lone"),
      new SessionNotice({ level: "info", text: { literal: "Closed." } }),
      new SleepCancelled({ id: "s", why: "wrote" }),
      new UserMessage({ text: "Run the tests" }),
      new ToolUse({ id: "b", tool: "Bash", input: { command: "pnpm vitest run" } }),
      end(0.1),
    )
    const counted = turnsOfEntries(conversation)
    const shown = turnsOf(itemsOf(conversation), { underWay: false, cut: false }).flatMap((turn) =>
      [...(turn.message === null ? [] : [turn.message]), ...turn.answer].map(
        (item) => [item.seq, turn.number] as const,
      ),
    )
    assert.strictEqual(shown.length, 10)
    for (const [seq, number] of shown) assert.strictEqual(counted[seq - 1], number, `seq ${seq}`)
  })
})

describe("searchTurns", () => {
  const turns = turnsOf(conversation, { underWay: false, cut: false })

  it("finds a text whatever its case and accents, in messages, calls and results", () => {
    assert.deepStrictEqual(searchTurns(turns, "ROUNDING"), [{ turn: "turn-2", seq: 2 }])
    assert.deepStrictEqual(searchTurns(turns, "cafe"), [{ turn: "turn-2", seq: 5 }])
    assert.deepStrictEqual(searchTurns(turns, "vitest"), [{ turn: "turn-8", seq: 9 }])
    // The path of a call, relative to where the session works.
    assert.deepStrictEqual(searchTurns(turns, "b.ts", "/work/api"), [{ turn: "turn-2", seq: 5 }])
    assert.deepStrictEqual(searchTurns(turns, "exit 1"), [{ turn: "turn-8", seq: 10 }])
  })

  it("finds nothing for a blank query", () => {
    assert.deepStrictEqual(searchTurns(turns, "  "), [])
    assert.strictEqual(searchable("Éclair"), "eclair")
  })
})

describe("fullTurns", () => {
  const turns = turnsOf(conversation, { underWay: false, cut: false })

  it("draws the recent turns in full, and those I opened or the search shows", () => {
    assert.deepStrictEqual(fullTurns(turns, new Set(), null, 2), [false, false, true, true])
    assert.deepStrictEqual(fullTurns(turns, new Set(["turn-1"]), { turn: "turn-2", seq: 2 }, 1), [
      true,
      true,
      false,
      true,
    ])
  })
})

describe("turnToJump", () => {
  const tops = [0, 400, 900]

  it("goes to the next or previous turn from where I read", () => {
    assert.strictEqual(turnToJump(tops, 0, 1), 400)
    assert.strictEqual(turnToJump(tops, 402, 1), 900)
    assert.strictEqual(turnToJump(tops, 500, -1), 400)
    assert.strictEqual(turnToJump(tops, 400, -1), 0)
  })

  it("stays when no turn is that way", () => {
    assert.isNull(turnToJump(tops, 900, 1))
    assert.isNull(turnToJump(tops, 0, -1))
  })
})

describe("stepHit", () => {
  it("goes round the hits, from the first or the last", () => {
    assert.strictEqual(stepHit(3, null, 1), 0)
    assert.strictEqual(stepHit(3, null, -1), 2)
    assert.strictEqual(stepHit(3, 2, 1), 0)
    assert.strictEqual(stepHit(3, 0, -1), 2)
    assert.isNull(stepHit(0, null, 1))
  })
})

describe("matchRangesOf", () => {
  it("finds the query case and accents aside, at its offsets in the text", () => {
    assert.deepStrictEqual(matchRangesOf("Café, then CAFE", "cafe"), [
      [0, 4],
      [11, 15],
    ])
    assert.deepStrictEqual(matchRangesOf("npm test", "  "), [])
    assert.deepStrictEqual(matchRangesOf("abc", "d"), [])
  })
})

describe("a turn opened by a command I ran", () => {
  it("is named by its command, as I would type it", () => {
    const text = commandMessageOf({
      command: "pnpm test\n--run",
      stdout: "",
      stderr: "",
      end: null,
    })
    const [turn] = turnsOf(itemsOf(entries(new UserMessage({ text }))), {
      underWay: false,
      cut: false,
    })
    assert.strictEqual(turn?.firstLine, "! pnpm test")
  })
})

describe("turnsOf, from the turns shown", () => {
  const first = turnsOf(conversation, { underWay: false, cut: false })

  it("gives the shown turns themselves when nothing changed", () => {
    assert.strictEqual(turnsOf(conversation, { underWay: false, cut: false }, first), first)
  })

  it("keeps each turn whose items are the same objects, and makes the others again", () => {
    // A last message arrives: the turns before it keep their objects.
    const more = [...conversation, { kind: "user", seq: 100, text: "Again" } as const]
    const next = turnsOf(more, { underWay: false, cut: false }, first)
    assert.strictEqual(next.length, first.length + 1)
    for (const [index, turn] of first.entries()) assert.strictEqual(next[index], turn)
    // The last turn's status moves: that turn alone is new.
    const running = turnsOf(conversation, { underWay: true, cut: false }, first)
    for (const [index, turn] of first.entries()) {
      if (index === first.length - 1) assert.notStrictEqual(running[index], turn)
      else assert.strictEqual(running[index], turn)
    }
  })
})
