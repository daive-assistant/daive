import { assert, describe, it } from "@effect/vitest"
import {
  driftOf,
  expectedAfter,
  type OwnWrite,
  type PageSnapshot,
  patchOf,
  replacedOnce,
} from "./drift.ts"

const TEXT = "## Decisions\n\nFirst line.\n\n- one\n- two\n\nLast line."
const PAGE: PageSnapshot = { title: "Export", status: "To do", text: TEXT }
const text = (now: string): PageSnapshot => ({ ...PAGE, text: now })
describe("what moved in a page", () => {
  it("is nothing when it is the same", () => {
    assert.deepStrictEqual(driftOf(PAGE, { ...PAGE }), [])
  })

  it("is told in one order", () => {
    assert.deepStrictEqual(driftOf(PAGE, { title: "Import", status: null, text: "a" }), [
      "text",
      "title",
      "status",
    ])
    assert.deepStrictEqual(driftOf(PAGE, { ...PAGE, status: "Doing" }), ["status"])
    assert.deepStrictEqual(driftOf(PAGE, { ...PAGE, title: "Exports" }), ["title"])
  })

  it("is no blank more or less", () => {
    for (const now of [
      TEXT.replaceAll("\n\n", "\n"),
      TEXT.replaceAll("\n", "\r\n"),
      `\n${TEXT}  \n\n`,
      TEXT.replace("First line.", "First  line. "),
      TEXT.replace("First line.\n\n- one", "First line. - one"),
    ]) {
      assert.deepStrictEqual(driftOf(PAGE, { ...text(now), title: " Export " }), [], now)
      assert.strictEqual(patchOf(TEXT, now), "", now)
    }
    assert.deepStrictEqual(driftOf(text("a b"), text("ab")), ["text"])
  })

  it("is not what Notion writes its own way", () => {
    const address = "https://app.notion.com/p/Login-00000000000040008000000000000031"
    const mention = `<mention url="${address.replace("Login-", "")}">Login</mention>`
    const file = "https://files.example/a.png"
    for (const [written, back] of [
      ["**a** and __b__", "<b>a</b> and <b>b</b>"],
      ["*a* and _b_, ~~c~~", "<i>a</i> and <i>b</i>, <s>c</s>"],
      ["Use `a*b*`", "Use <code>a*b*</code>"],
      ["* a\n+ b", "- a\n- b"],
      ["a\\\nb", "a<br />b"],
      ["a<br>b", "a<br />b"],
      ["1\\. a\\_b", "1. a_b"],
      ["```typescript\na\n```", "```ts\na\n```"],
      ["|a|b|\n|-|:-:|\n|1|2|", "|a|b|\n| --- | :---: |\n|1|2|"],
      ["<callout>a</callout>", "<callout>\na\n</callout>"],
      [`See ${address}.`, `See ${mention}.`],
      [
        `![a](${file}?X-Amz-Date=1&X-Amz-Signature=a)`,
        `![a](${file}?X-Amz-Date=2&X-Amz-Signature=b)`,
      ],
    ] as const) {
      assert.deepStrictEqual(driftOf(text(written), text(back)), [], written)
      assert.strictEqual(patchOf(written, back), "", written)
    }
  })

  it("is any other change, however small", () => {
    for (const [before, now] of [
      ["a", "**a**"],
      ["**a**", "*a*"],
      ["- a", "- [ ] a"],
      ["- [ ] a", "- [x] a"],
      ["\\<b>a", "<b>a"],
      ["```\n*a*\n```", "```\n_a_\n```"],
      ["`*a*`", "`_a_`"],
      ["https://a.b/c?d=1", "https://a.b/c?d=2"],
      ["a", "a\n\n---"],
      ["1. a", "2. a"],
    ] as const) {
      assert.deepStrictEqual(driftOf(text(before), text(now)), ["text"], `${before} → ${now}`)
      assert.notStrictEqual(patchOf(before, now), "", `${before} → ${now}`)
    }
  })
})

describe("what the page should be after a write of Daive's own", () => {
  const after = (write: OwnWrite, before = PAGE) => expectedAfter(before, write)

  it("has the text replaced, as it is written", () => {
    const write: OwnWrite = { _tag: "Replace", old: "First line.", new: "Paid $1, $& and $$." }
    assert.strictEqual(
      after(write).text,
      TEXT.replace("First line.", () => "Paid $1, $& and $$."),
    )
    assert.deepStrictEqual(driftOf(after(write), text(after(write).text)), [])
  })

  it("stays as it was when the text is not there, or there twice", () => {
    assert.strictEqual(after({ _tag: "Replace", old: "Gone", new: "x" }).text, TEXT)
    assert.strictEqual(after({ _tag: "Replace", old: "line.", new: "x" }).text, TEXT)
    assert.strictEqual(replacedOnce("aaa", "aa", "b"), "aaa")
    assert.strictEqual(replacedOnce("a", "", "b"), "a")
  })

  it("has the text put at the end, or after its heading", () => {
    const insert = (where: string | null, before = PAGE) =>
      after({ _tag: "Insert", text: "- new", after: where }, before).text
    assert.strictEqual(insert(null), `${TEXT}\n\n- new`)
    assert.strictEqual(insert(null, text("")), "- new")
    assert.deepStrictEqual(
      driftOf(text(insert("## Decisions")), text(TEXT.replace("\n\nFirst", "\n\n- new\n\nFirst"))),
      [],
    )
    assert.strictEqual(insert("## Gone"), TEXT)
    assert.strictEqual(insert("# A", text("# A\n\n# A")), "# A\n\n# A")
  })

  it("has its status, or its title", () => {
    assert.strictEqual(after({ _tag: "Status", status: "Done" }).status, "Done")
    assert.strictEqual(after({ _tag: "Title", title: "Import" }).title, "Import")
  })

  it("still shows what a colleague changed beside it", () => {
    const start = after({ _tag: "Insert", text: "**Done** by Claude", after: null })
    const now = text(`${TEXT.replace("- two", "- 2")}\n\n<b>Done</b> by Claude`)
    assert.deepStrictEqual(driftOf(start, now), ["text"])
    assert.deepStrictEqual(
      patchOf(start.text, now.text)
        .split("\n")
        .filter((line) => /^[-+]/.test(line)),
      ["-- two", "+- 2"],
    )
  })
})
