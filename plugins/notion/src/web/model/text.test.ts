import { assert, describe, it } from "@effect/vitest"
import { shownText, type TextWords } from "./text.ts"

const WORDS: TextWords = {
  notShown: "Not shown",
  image: "Image",
  untitled: "Untitled",
  mention: (name) => `@${name}`,
  range: (start, end) => `${start} to ${end}`,
}
const PAGE = "https://www.notion.so/page"
const shown = (markdown: string) => shownText(markdown, PAGE, WORDS)

/** One line per form of Notion's Markdown: what it is, what it says, what Daive draws. */
const FORMS: ReadonlyArray<readonly [string, string, string]> = [
  ["plain Markdown", "# Title\n\n- a\n  - b\n\n- [x] done", "# Title\n\n- a\n  - b\n\n- [x] done"],
  ["an escaped tag", "a \\<b> c", "a \\<b> c"],
  ["a tag in inline code", "say `<callout>` here", "say `<callout>` here"],
  ["a tag in a fence", "```html\n<callout>\n![a](b)\n```", "```html\n<callout>\n![a](b)\n```"],
  ["bold, italic, struck", "<b>a</b> <i>b</i> <s>c</s>", "**a** *b* ~~c~~"],
  ["underline and color", '<u>a</u> <span color="red">b</span>', "a b"],
  ["a line break", "a<br />b", "a\\\nb"],
  ["a person", '<mention url="user://1">Ada_L</mention>', "@Ada\\_L"],
  [
    "a page mentioned",
    '<mention url="https://www.notion.so/x">Specs</mention>',
    "[Specs](<https://www.notion.so/x>)",
  ],
  [
    "a page mentioned without its title",
    '<mention url="https://www.notion.so/x" />',
    "[Untitled](<https://www.notion.so/x>)",
  ],
  ["a day", '<date start="2026-12-01" />', "2026-12-01"],
  ["two days", '<date start="2026-12-01" end="2026-12-04" />', "2026-12-01 to 2026-12-04"],
  ["a callout", '<callout icon="💡">\nOne\n\nTwo\n</callout>', "> 💡 One\n>\n> Two"],
  ["a quote", "<quote>\nOne\n</quote>", "> One"],
  ["a toggle", "<toggle>\nTitle\n\nInside\n</toggle>", "- Title\n\n  Inside"],
  ["a toggle heading", '<toggle heading="h2">\nTitle\n\nInside\n</toggle>', "## Title\n\nInside"],
  [
    "columns",
    "<columns>\n<column>\nLeft\n</column>\n<column>\nRight\n</column>\n</columns>",
    "Left\n\nRight",
  ],
  ["a list of tags", "<ol><li>a</li><li>b</li></ol>", "1. a\n2. b"],
  ["a task of tags", '<todo checked="true">a</todo>', "- [x] a"],
  ["an equation", "$$\nx < y\n$$", "```\nx < y\n```"],
  [
    "a table",
    '<table header-row="true"><tr><td>A</td><td>B</td></tr><tr><td>1|2</td><td>x<br />y</td></tr></table>',
    "| A | B |\n| --- | --- |\n| 1\\|2 | x y |",
  ],
  ["a table without a header", "<table><tr><td>1</td></tr></table>", "|  |\n| --- |\n| 1 |"],
  ["an image", "![a cat](https://files.example/cat.png?sig=1)", `[Image](<${PAGE}>)`],
  ["an image of tags", '<image source="https://f.example/a">cat</image>', `[Image](<${PAGE}>)`],
  [
    "a page under it",
    '<page url="https://www.notion.so/y">Child</page>',
    "[Child](<https://www.notion.so/y>)",
  ],
  [
    "a bookmark",
    '<bookmark source="https://example.com/a"></bookmark>',
    "[https://example.com/a](<https://example.com/a>)",
  ],
  ["a synced block", "<synced-block>\nSame\n</synced-block>", "Same"],
  ["a table of contents", "a\n\n<table-of-contents />\n\nb", "a\n\n\n\nb"],
]

describe("the text of a page", () => {
  for (const [name, from, to] of FORMS)
    it(`draws ${name}`, () => {
      assert.strictEqual(shown(from).markdown, to)
      assert.strictEqual(shown(from).notShown, 0)
    })

  it("says what it cannot draw, and counts it", () => {
    const text = shown(
      'a\n\n<unknown url="x" alt="form" />\n\n<file source="f">plan.pdf</file>\n\nb',
    )
    assert.strictEqual(
      text.markdown,
      `a\n\n[Not shown](<${PAGE}>)\n\nplan.pdf · [Not shown](<${PAGE}>)\n\nb`,
    )
    assert.strictEqual(text.notShown, 2)
  })

  it("never links to an address that is not one of the web", () => {
    const text = shown('<page url="javascript:alert(1)">Click</page>').markdown
    assert.strictEqual(text, "Click")
  })

  it("keeps the words of a tag that never closes, and of one that only closes", () => {
    assert.strictEqual(shown("<callout>\nkept").markdown, "\\<callout>\nkept")
    assert.strictEqual(shown("kept</callout>").markdown, "kept\\</callout>")
  })

  it("never lets a name become a link or a mark", () => {
    const text = shown('<mention url="user://1">[a](https://evil.example)</mention>').markdown
    assert.isFalse(/(?<!\\)\[/.test(text))
  })

  it("keeps a block of a list item in its item", () => {
    assert.strictEqual(
      shown('- <page url="https://www.notion.so/y">Child</page>\n- b').markdown.startsWith(
        "- [Child](<https://www.notion.so/y>)",
      ),
      true,
    )
  })

  it("reads a long text in no time", () => {
    // Far under it when linear, far over when not: a loaded machine must not make it fail.
    const start = performance.now()
    shown(`${"<callout>".repeat(2000)}${"`".repeat(5000)}${"a <b>b</b> \n".repeat(5000)}`)
    assert.isBelow(performance.now() - start, 5000)
  })
})
