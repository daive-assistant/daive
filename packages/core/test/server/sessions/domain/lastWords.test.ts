import {
  AssistantText,
  LAST_WORDS_LIMIT,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  foldLastOfTurn,
  oneLine,
  toolTargetOf,
} from "../../../../src/server/sessions/domain/lastWords.ts"

const empty = { lastWords: null, lastTool: null }

describe("oneLine", () => {
  it("collapses whitespace and cuts with an ellipsis", () => {
    expect(oneLine("  I run\n\nthe   tests ", 50)).toBe("I run the tests")
    expect(oneLine("abcdefghij", 5)).toBe("abcd…")
  })
})

describe("toolTargetOf", () => {
  it("reads the path, the command's first line, the pattern", () => {
    expect(toolTargetOf({ file_path: "src/login.ts" })).toBe("src/login.ts")
    expect(toolTargetOf({ command: "npm test\nnpm run lint" })).toBe("npm test")
    expect(toolTargetOf({ pattern: "TODO", path: "src" })).toBe("TODO")
  })
  it("names nothing when the input says nothing it knows", () => {
    expect(toolTargetOf({ todos: [] })).toBeNull()
    expect(toolTargetOf("text")).toBeNull()
    expect(toolTargetOf({ command: "  " })).toBeNull()
  })
})

describe("foldLastOfTurn", () => {
  it("keeps Claude's last text and last tool of the turn", () => {
    const events = [
      new UserMessage({ text: "fix it" }),
      new AssistantText({ text: "I look." }),
      new ToolUse({ id: "1", tool: "Bash", input: { command: "npm test" } }),
      new AssistantText({ text: "Fixed\nthe import." }),
      new TurnFinished({ error: null, costUsd: 0.1, durationMs: 10 }),
    ]
    expect(events.reduce(foldLastOfTurn, empty)).toEqual({
      lastWords: "Fixed the import.",
      lastTool: { tool: "Bash", target: "npm test" },
    })
  })
  it("forgets the last turn's when I write again", () => {
    const before = { lastWords: "Done.", lastTool: { tool: "Read", target: "a.ts" } }
    expect(foldLastOfTurn(before, new UserMessage({ text: "and now?" }))).toEqual(empty)
  })
  it("cuts long words and ignores an empty text", () => {
    const long = foldLastOfTurn(empty, new AssistantText({ text: "a".repeat(500) }))
    expect(long.lastWords?.length).toBe(LAST_WORDS_LIMIT)
    expect(foldLastOfTurn(long, new AssistantText({ text: "  " }))).toBe(long)
  })
})
