import {
  AssistantText,
  AssistantThinking,
  cancelledPrefixOf,
  commandMessageOf,
  literal,
  pluginMessageOf,
  SessionEntry,
  type SessionEvent,
  SessionNotice,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { textsOf, turnTextOf } from "../../../../src/server/sessions/domain/sessionTexts.ts"

const entriesOf = (...events: ReadonlyArray<SessionEvent>) =>
  events.map((event, index) => new SessionEntry({ seq: index + 1, at: 1000 + index, event }))

/** What Claude was asked by the message `text`, as a plugin reads it. */
const asked = (text: string) =>
  textsOf(entriesOf(new UserMessage({ text }))).map((said) => [said.who, said.text])

const RUN = '<daive-runs id="r1">done</daive-runs>\nThe run ended.'
const EVENTS = '<daive-events version="1">\n<event/>\n</daive-events>\nEvents you listen to.'
const WAKE = '<daive-wake id="s1">\nYou asked Daive to wake you up.\n</daive-wake>'

describe("what was said in a session", () => {
  it("is my messages and what Claude said, in order, and nothing else", () => {
    const said = textsOf(
      entriesOf(
        new UserMessage({ text: "Why is the total wrong?" }),
        new AssistantThinking({ text: "Let me think of the rounding." }),
        new AssistantText({ text: "  I read the invoice first.  " }),
        new ToolUse({ id: "t", tool: "Read", input: { file_path: "/work/secret.ts" } }),
        new ToolResult({ id: "t", isError: false, text: "the whole file" }),
        new SessionNotice({ level: "info", text: literal("Daive says") }),
        new AssistantText({ text: " \n " }),
        new AssistantText({ text: "It rounds twice." }),
        new TurnFinished({ error: null, costUsd: null, durationMs: null }),
        new UserMessage({ text: "Fix it" }),
      ),
    )
    assert.deepStrictEqual(said, [
      { at: 1000, who: "me", text: "Why is the total wrong?" },
      { at: 1002, who: "claude", text: "I read the invoice first." },
      { at: 1007, who: "claude", text: "It rounds twice." },
      { at: 1009, who: "me", text: "Fix it" },
    ])
  })

  it("has my message out of the letters and the line Daive put before it", () => {
    assert.deepStrictEqual(asked(`${RUN}\n\n${EVENTS}\n\nAnd now?`), [["me", "And now?"]])
    assert.deepStrictEqual(asked(`${cancelledPrefixOf("s1")}Stop waiting`), [
      ["me", "Stop waiting"],
    ])
    assert.deepStrictEqual(asked(`${RUN}\n\n${cancelledPrefixOf("s1")}Both`), [["me", "Both"]])
  })

  it("leaves out a message that is Daive's alone: letters, a wake-up", () => {
    assert.deepStrictEqual(asked(RUN), [])
    assert.deepStrictEqual(asked(WAKE), [])
    assert.deepStrictEqual(asked(`${RUN}\n\n${WAKE}`), [])
  })

  it("has a plugin's message out of its envelope", () => {
    const round = pluginMessageOf("Round 7 of 20. Make it pass.", literal("Round 7"))
    assert.deepStrictEqual(asked(round), [["me", "Round 7 of 20. Make it pass."]])
    assert.deepStrictEqual(asked(`${RUN}\n\n${round}`), [["me", "Round 7 of 20. Make it pass."]])
  })

  it("leaves out a command I ran, what it printed, and Claude Code's note before it", () => {
    const ran = commandMessageOf({
      command: "cat .env",
      stdout: "TOKEN=1",
      stderr: "",
      end: { _tag: "Exited", code: 0 },
    })
    assert.deepStrictEqual(asked(ran), [])
    assert.deepStrictEqual(asked(`${RUN}\n\n${ran}`), [])
    assert.deepStrictEqual(asked("<bash-input>ls</bash-input>"), [])
    assert.deepStrictEqual(asked("<bash-stdout>a.ts</bash-stdout><bash-stderr></bash-stderr>"), [])
    assert.deepStrictEqual(asked("<local-command-caveat>x</local-command-caveat>"), [])
  })
})

describe("turnTextOf", () => {
  it("keeps 8,000 characters at most, cut with an ellipsis", () => {
    assert.strictEqual(turnTextOf("a".repeat(8_000)), "a".repeat(8_000))
    const cut = turnTextOf("a".repeat(8_001))
    assert.strictEqual(cut.length, 8_000)
    assert.isTrue(cut.endsWith("a…"))
  })
})
