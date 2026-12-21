import {
  AssistantText,
  SessionEntry,
  type SessionEvent,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  absoluteIn,
  type FoundEdit,
  readEdits,
  startEdits,
  whyTextOf,
} from "../../../../src/server/sessions/domain/sessionEdits.ts"

/** The edits `events` list, read in one go, as the session `s1` in `/work` gives them. */
const editsOf = (...events: ReadonlyArray<SessionEvent>): ReadonlyArray<FoundEdit> => {
  let read = startEdits("s1", "/work")
  const found: Array<FoundEdit> = []
  events.forEach((event, index) => {
    const [next, edits] = readEdits(
      read,
      new SessionEntry({ seq: index + 1, at: 1000 + index, event }),
    )
    read = next
    found.push(...edits)
  })
  return found
}

const ok = (id: string, text = "The file has been updated successfully.") =>
  new ToolResult({ id, isError: false, text })
const edit = (id: string, input: Record<string, unknown>) =>
  new ToolUse({ id, tool: "Edit", input: { file_path: "src/a.ts", ...input } })

describe("the edits of a session", () => {
  it("lists an Edit once its result came without error, at the place of its call", () => {
    const [found, ...rest] = editsOf(
      new UserMessage({ text: "Sign the webhooks" }),
      new AssistantText({ text: "The body is sent unsigned from one place." }),
      edit("e1", { old_string: "send(body)", new_string: "send(sign(body))" }),
      ok("e1"),
    )
    assert.deepStrictEqual(rest, [])
    assert.deepStrictEqual(found, {
      session: "s1",
      toolUse: "e1",
      part: 0,
      seq: 3,
      turn: 1,
      at: 1002,
      file: "/work/src/a.ts",
      tool: "Edit",
      before: "send(body)",
      after: "send(sign(body))",
      everywhere: false,
      created: false,
      why: { text: "The body is sent unsigned from one place.", said: "claude" },
    })
  })

  it("lists each part of a MultiEdit, and says when one replaced every occurrence", () => {
    const found = editsOf(
      new UserMessage({ text: "Rename it" }),
      new ToolUse({
        id: "m",
        tool: "MultiEdit",
        input: {
          file_path: "/elsewhere/b.ts",
          edits: [
            { old_string: "a", new_string: "b", replace_all: true },
            { nope: 1 },
            { old_string: "c", new_string: "d" },
          ],
        },
      }),
      ok("m"),
    )
    assert.deepStrictEqual(
      found.map((one) => [one.tool, one.part, one.before, one.after, one.everywhere, one.file]),
      [
        ["MultiEdit", 0, "a", "b", true, "/elsewhere/b.ts"],
        ["MultiEdit", 2, "c", "d", false, "/elsewhere/b.ts"],
      ],
    )
  })

  it("says a Write created its file only when its result says so", () => {
    const write = (id: string) =>
      new ToolUse({ id, tool: "Write", input: { file_path: "new.ts", content: "export {}\n" } })
    const found = editsOf(
      new UserMessage({ text: "Write them" }),
      write("w1"),
      ok("w1", "File created successfully at: /work/new.ts\n\nDaive reloaded nothing."),
      write("w2"),
      ok("w2", "The file /work/new.ts has been updated successfully."),
    )
    assert.deepStrictEqual(
      found.map((one) => [one.toolUse, one.before, one.after, one.created]),
      [
        ["w1", null, "export {}\n", true],
        ["w2", null, "export {}\n", false],
      ],
    )
  })

  it("leaves out an edit whose result is an error, one with no result, and other tools", () => {
    const found = editsOf(
      new UserMessage({ text: "Try" }),
      edit("bad", { old_string: "x", new_string: "y" }),
      new ToolResult({ id: "bad", isError: true, text: "String to replace not found in file." }),
      new ToolUse({ id: "r", tool: "Read", input: { file_path: "src/a.ts" } }),
      ok("r"),
      edit("waits", { old_string: "x", new_string: "y" }),
      new TurnFinished({ error: null, costUsd: null, durationMs: null }),
    )
    assert.deepStrictEqual(found, [])
  })

  it("leaves out what wrote more than 20,000 characters", () => {
    const found = editsOf(
      new UserMessage({ text: "Fill it" }),
      edit("big", { old_string: "x", new_string: "y".repeat(20_001) }),
      ok("big"),
      edit("edge", { old_string: "x", new_string: "y".repeat(20_000) }),
      ok("edge"),
    )
    assert.deepStrictEqual(
      found.map((one) => one.toolUse),
      ["edge"],
    )
  })

  it("says why from Claude's last words in the turn, else from my message of that turn", () => {
    const found = editsOf(
      new UserMessage({ text: "Fix the total" }),
      edit("first", { old_string: "a", new_string: "b" }),
      ok("first"),
      new AssistantText({ text: "Rounding first." }),
      new AssistantText({ text: "  Then the total.  " }),
      edit("second", { old_string: "a", new_string: "b" }),
      ok("second"),
      new UserMessage({
        text: '<daive-runs id="r1">done</daive-runs>\nThe run ended.\n\nNow the tests',
      }),
      edit("third", { old_string: "a", new_string: "b" }),
      ok("third"),
    )
    assert.deepStrictEqual(
      found.map((one) => [one.toolUse, one.turn, one.why]),
      [
        ["first", 1, { text: "Fix the total", said: "me" }],
        ["second", 1, { text: "Then the total.", said: "claude" }],
        ["third", 2, { text: "Now the tests", said: "me" }],
      ],
    )
  })

  it("keeps a call asked again at its first place, and lists it once", () => {
    const found = editsOf(
      new UserMessage({ text: "Go" }),
      edit("e", { old_string: "a", new_string: "b" }),
      new UserMessage({ text: "Again" }),
      edit("e", { old_string: "a", new_string: "c" }),
      ok("e"),
      ok("e"),
    )
    assert.deepStrictEqual(
      found.map((one) => [one.seq, one.turn, one.after]),
      [[2, 1, "c"]],
    )
  })
})

describe("whyTextOf", () => {
  it("keeps 400 characters at most, cut with an ellipsis", () => {
    assert.strictEqual(whyTextOf("  short  "), "short")
    const cut = whyTextOf("a".repeat(500))
    assert.strictEqual(cut.length, 400)
    assert.isTrue(cut.endsWith("…"))
    assert.strictEqual(whyTextOf("b".repeat(400)), "b".repeat(400))
    // Never half of a character outside the basic plane.
    const emoji = whyTextOf(`${"c".repeat(398)}😀😀`)
    assert.isAtMost(emoji.length, 400)
    assert.isFalse(/[\uD800-\uDBFF]…$/.test(emoji))
  })
})

describe("absoluteIn", () => {
  it("resolves a path relative to the session's folder, and leaves an absolute one", () => {
    assert.strictEqual(absoluteIn("/work", "src/a.ts"), "/work/src/a.ts")
    assert.strictEqual(absoluteIn("/work/api", "../b/./c.ts"), "/work/b/c.ts")
    assert.strictEqual(absoluteIn("/work", "/etc/x"), "/etc/x")
  })
})
