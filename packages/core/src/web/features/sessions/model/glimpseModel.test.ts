import type { GlimpseRow } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { glimpseOf } from "./glimpseModel.ts"

const said = (seq: number, text: string): GlimpseRow => ({
  seq,
  at: seq,
  line: { _tag: "Said", text },
})
const called = (seq: number, tool: string, target: string): GlimpseRow => ({
  seq,
  at: seq,
  line: { _tag: "Called", tool, target },
})

describe("what a glimpse shows", () => {
  it("words a call as its page does and keeps the last rows, oldest first", () => {
    const rows = [
      said(1, "Looking at it"),
      called(2, "Bash", "pnpm test"),
      called(3, "Read", "src/a.ts"),
      { seq: 4, at: 4, line: { _tag: "Asked", text: "Which branch?" } } satisfies GlimpseRow,
    ]
    assert.deepStrictEqual(glimpseOf({ lastWords: null }, rows, 3), [
      { key: "2", kind: "called", verb: "verbShell", subject: "pnpm test" },
      { key: "3", kind: "called", verb: "verbRead", subject: "src/a.ts" },
      { key: "4", kind: "asked", text: "Which branch?" },
    ])
  })

  it("names a tool its verb does not name", () => {
    assert.deepStrictEqual(
      glimpseOf({ lastWords: null }, [called(1, "mcp__linear__save_issue", "ENG-1")], 1),
      [{ key: "1", kind: "called", verb: "verbMcp", subject: "linear › save_issue ENG-1" }],
    )
  })

  it("puts Claude's words on one line of plain text", () => {
    assert.deepStrictEqual(
      glimpseOf({ lastWords: null }, [said(1, "a\n\u001b[31mb\u001b[0m")], 1),
      [{ key: "1", kind: "said", text: "a b" }],
    )
  })

  it("falls back to the last words of the session, and shows nothing without", () => {
    assert.deepStrictEqual(glimpseOf({ lastWords: "All green" }, [], 2), [
      { key: "last-words", kind: "said", text: "All green" },
    ])
    assert.deepStrictEqual(glimpseOf({ lastWords: null }, [], 2), [])
    assert.deepStrictEqual(glimpseOf({ lastWords: "  " }, [], 2), [])
  })

  it("shows nothing for no rows", () => {
    assert.deepStrictEqual(glimpseOf({ lastWords: "x" }, [said(1, "y")], 0), [])
  })
})
