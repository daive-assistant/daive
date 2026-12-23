import { assert, describe, it } from "@effect/vitest"
import type { NotionPage, PageComment, PageText } from "../../shared/index.ts"
import {
  COMMENTS_AT_MOST,
  CUT_AT,
  commentsTextOf,
  headingsOf,
  holdsWords,
  pieceOf,
  type Reading,
  readingText,
} from "./reading.ts"

const page: NotionPage = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "Export as CSV",
  url: "https://app.notion.com/p/1",
  icon: null,
  source: "tasks",
  key: "TASK-31",
  status: "In progress",
  group: "doing",
  person: "Ana",
  due: null,
  properties: {
    status: { _tag: "Status", name: "In progress", group: "doing" },
    team: { _tag: "Options", options: ["Web"] },
    empty: { _tag: "Text", text: "" },
  },
  editedAt: "2026-12-23T14:02:00.000Z",
}
const comment = (n: number, text: string): PageComment => ({
  id: `c${n}`,
  discussion: `d${n}`,
  author: n === 1 ? "" : "Ana",
  authorId: null,
  text,
  at: "2026-12-23T14:00:00.000Z",
})
const textOf = (markdown: string, more: Partial<PageText> = {}): PageText => ({
  markdown,
  truncated: false,
  notShown: 0,
  comments: [],
  readAt: Date.parse("2026-12-23T14:02:00.000Z"),
  ...more,
})
const read = (text: PageText, from = 0, more: Partial<Reading> = {}): string => {
  const piece = pieceOf(text.markdown, from)
  assert.isNotNull(piece)
  if (piece === null) return ""
  return readingText({
    page,
    database: {
      id: "tasks",
      database: null,
      title: "Tasks",
      url: "",
      properties: [{ id: "team", name: "Team", type: "multi_select", options: [] }],
    },
    text,
    piece,
    once: false,
    fromCopy: false,
    ...more,
  })
}

describe("pieceOf", () => {
  it("gives a short text whole, and an empty one too", () => {
    assert.deepStrictEqual(pieceOf("one", 0), { start: 0, end: 3, text: "one", next: null })
    assert.deepStrictEqual(pieceOf("", 0), { start: 0, end: 0, text: "", next: null })
    assert.isNull(pieceOf("one", 3))
    assert.strictEqual(pieceOf("one", Number.NaN)?.text, "one")
    assert.strictEqual(pieceOf("one", -4)?.text, "one")
  })

  it("cuts a long one at the end of a line, and the pieces make the text again", () => {
    const text = Array.from({ length: 9_000 }, (_, n) => `line ${n} \u{1F4C4}`).join("\n")
    let whole = ""
    for (let from: number | null = 0; from !== null; ) {
      const piece = pieceOf(text, from)
      assert.isNotNull(piece)
      if (piece === null) break
      assert.isAtMost(piece.text.length, CUT_AT)
      if (piece.next !== null) assert.isTrue(piece.text.endsWith("\n"))
      whole += piece.text
      from = piece.next
    }
    assert.strictEqual(whole, text)
  })

  it("never cuts a character in two, on a line that does not end", () => {
    const text = `a${"\u{1F4C4}".repeat(CUT_AT)}`
    const piece = pieceOf(text, 0)
    assert.strictEqual(piece?.end, CUT_AT - 1)
    assert.notMatch(piece?.text ?? "", /\p{Surrogate}/u)
    assert.notMatch(pieceOf(text, 2)?.text ?? "", /\p{Surrogate}/u)
  })
})

describe("headingsOf", () => {
  it("says where each starts, those of a block of code left out", () => {
    const text = "# One\ntext\n```md\n# no\n```\n## Two"
    const found = headingsOf(text)
    assert.deepStrictEqual(
      found.map(({ heading }) => heading),
      ["# One", "## Two"],
    )
    for (const { from, heading } of found) assert.isTrue(text.slice(from).startsWith(heading))
  })
})

describe("readingText", () => {
  it("gives the text to the letter, fenced, its properties by name and its comments", () => {
    const markdown = 'Users **export** every column.\n\n````\n```\n````\n<unknown url="x"/>'
    const said = read(textOf(markdown, { comments: [comment(1, "Which ones?")], notShown: 2 }))
    assert.include(said, `\`\`\`\`\`\n${markdown}\n\`\`\`\`\``)
    assert.include(said, '"Team": "Web"')
    assert.include(said, '"database": "Tasks"')
    assert.notInclude(said, "empty")
    assert.include(said, '"discussion": "d1"')
    assert.include(said, "Someone")
    assert.include(said, "2 of its blocks")
    // Nothing of Notion stands out of a fence.
    const outside = said.replace(/^(`{3,})\n[\s\S]*?\n\1$/gm, "")
    for (const theirs of ["Export", "Web", "export", "Which"]) assert.notInclude(outside, theirs)
  })

  it("gives a long text a piece at a time, with its headings and where to go on", () => {
    const text = textOf(`# Start\n${"word\n".repeat(CUT_AT / 4)}# End\nlast`, {
      comments: [comment(2, "Which ones?")],
    })
    const first = read(text)
    const next = pieceOf(text.markdown, 0)?.next ?? 0
    assert.include(first, `Read on with from: ${next}.`)
    assert.include(first, '"heading": "# End"')
    assert.include(first, "Which ones?")
    const rest = read(text, next)
    assert.include(rest, "last")
    assert.notInclude(rest, "Read on")
    assert.notInclude(rest, "Which ones?")
  })

  it("says what was read once, from the copy, cut or empty", () => {
    assert.include(read(textOf(""), 0, { once: true }), "read this page once")
    assert.include(read(textOf("")), "It has no text.")
    assert.include(read(textOf("a"), 0, { fromCopy: true }), "2026-12-23T14:02:00.000Z")
    assert.include(read(textOf("a", { truncated: true })), "Notion cut the text")
  })
})

describe("commentsTextOf", () => {
  it("keeps the last ones that fit, in their order", () => {
    const long = "x".repeat(COMMENTS_AT_MOST / 2)
    const said = commentsTextOf([comment(2, "first"), comment(3, long), comment(4, "last")])
    assert.isTrue(said.startsWith("**Ana**"))
    assert.isBelow(said.indexOf("first"), said.indexOf("last"))
    const cut = commentsTextOf([comment(2, "first"), comment(3, long + long), comment(4, "last")])
    assert.notInclude(cut, "first")
    assert.include(cut, "last")
  })
})

describe("holdsWords", () => {
  it("looks for every word in the title, the key and the properties", () => {
    assert.isTrue(holdsWords(page, "csv EXPORT"))
    assert.isTrue(holdsWords(page, "task-31 web"))
    assert.isFalse(holdsWords(page, "csv salary"))
  })
})
