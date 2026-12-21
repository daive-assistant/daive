import { assert, describe, it } from "@effect/vitest"
import {
  AssistantText,
  PermissionAnswered,
  PermissionAsked,
  PermissionRequest,
  SessionEntry,
  type SessionEvent,
  SleepCancelled,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "./Session.ts"
import { turnAfter, turnsOfEntries } from "./turns.ts"

const entries = (...events: ReadonlyArray<SessionEvent>) =>
  events.map((event, index) => new SessionEntry({ seq: index + 1, at: 0, event }))

const say = (text: string) => new AssistantText({ text })
const ask = (text: string) => new UserMessage({ text })
const call = (id: string) => new ToolUse({ id, tool: "Bash", input: { command: "ls" } })
const result = (id: string) => new ToolResult({ id, isError: false, text: "ok" })
const end = new TurnFinished({ error: null, costUsd: null, durationMs: null })
const request = (id: string) =>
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

describe("turnAfter", () => {
  it("opens a turn at a message, and at the first thing shown", () => {
    assert.strictEqual(turnAfter(0, false), 1)
    assert.strictEqual(turnAfter(0, true), 1)
    assert.strictEqual(turnAfter(1, true), 2)
    assert.strictEqual(turnAfter(2, false), 2)
  })
})

describe("turnsOfEntries", () => {
  it("counts a turn at each message, what came first in a turn of its own", () => {
    assert.deepStrictEqual(
      turnsOfEntries(entries(say("Hello"), ask("Fix it"), call("a"), result("a"), end, ask("Go"))),
      [1, 2, 2, 2, 2, 3],
    )
    assert.deepStrictEqual(turnsOfEntries(entries(ask("Fix it"), say("Done"))), [1, 1])
  })

  it("counts nothing for what shows nothing before the first item", () => {
    assert.deepStrictEqual(
      turnsOfEntries(
        entries(result("x"), new SleepCancelled({ id: "s", why: "wrote" }), ask("Hi")),
      ),
      [0, 0, 1],
    )
  })

  it("leaves Claude Code's note before a `!` command out, and joins a command's output", () => {
    const caveat = ask("<local-command-caveat>Caveat: for Claude.</local-command-caveat>")
    const input = ask("<bash-input>ls</bash-input>")
    const output = ask("<bash-stdout>a.ts</bash-stdout><bash-stderr></bash-stderr>")
    assert.deepStrictEqual(
      turnsOfEntries(entries(ask("Hi"), caveat, input, output, ask("Next"))),
      [1, 1, 2, 2, 3],
    )
    // An output that follows no command waiting for it is a message of its own.
    assert.deepStrictEqual(turnsOfEntries(entries(ask("Hi"), say("Yes"), output)), [1, 1, 2])
  })

  it("keeps a call asked again and a request on its call in their turn", () => {
    assert.deepStrictEqual(
      turnsOfEntries(
        entries(
          ask("One"),
          call("a"),
          request("a"),
          new PermissionAnswered({ requestId: "a", allowed: true }),
          ask("Two"),
          call("a"),
          request("b"),
        ),
      ),
      [1, 1, 1, 1, 2, 2, 2],
    )
  })
})
