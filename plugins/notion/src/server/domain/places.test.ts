import { assert, describe, it } from "@effect/vitest"
import { aboutLine, headingOf, isSameValue, isTextThere } from "./places.ts"

const PAGE =
  'Intro\n\n## Scope\n\nAll.\n\n```md\n## Decisions\n```\n\n### Later {color="red"}\n\nEnd.'

describe("the heading a text goes after", () => {
  it("is named with or without its marks and its capitals, and is its whole line", () => {
    for (const named of ["Scope", "## Scope", "scope"]) {
      assert.deepStrictEqual(headingOf(PAGE, named), { _tag: "Found", line: "## Scope" })
    }
    assert.deepStrictEqual(headingOf(PAGE, "Later"), {
      _tag: "Found",
      line: '### Later {color="red"}',
    })
  })

  it("is missing in a block of code, and not sure when its line is there twice", () => {
    assert.strictEqual(headingOf(PAGE, "Decisions")._tag, "Missing")
    assert.strictEqual(headingOf(PAGE, " ")._tag, "Missing")
    assert.strictEqual(headingOf("## A\n\nx\n\n## A", "A")._tag, "Twice")
    // Its line is also the start of another: Notion would find it twice.
    assert.strictEqual(headingOf("## Scope\n\n## Scope of work", "Scope")._tag, "Twice")
  })
})

describe("what is there already", () => {
  it("is the text expected, or the one added once more, never a page that did not change", () => {
    const of = (now: string) =>
      isTextThere({ before: "A\n\nB", expected: "A\n\nB\n\nC", added: "C", now })
    assert.isFalse(of("A\n\nB"))
    assert.isTrue(of("A\n\nB\n\nC"))
    // Someone else wrote meanwhile.
    assert.isTrue(of("Z\n\nB\n\nC"))
    assert.isFalse(of("Z\n\nB"))
  })

  it("is not a change of form alone, unless it is seen: an image signed anew looks the same", () => {
    const image = (signature: string) =>
      `![](https://files.example.com/a.png?X-Amz-Signature=${signature})`
    for (const [old, added] of [
      ["- a\n- b", "- a\n\t- b"],
      ["```js\nx()\n```", "```ts\nx()\n```"],
      ["```py\nif a:\nb()\n```", "```py\nif a:\n    b()\n```"],
    ] as const) {
      const of = (text: string, signature: string) =>
        isTextThere({
          before: `${old}\n\n${image("1")}`,
          expected: `${added}\n\n${image("1")}`,
          added,
          now: `${text}\n\n${image(signature)}`,
        })
      assert.isFalse(of(old, "2"), added)
      assert.isTrue(of(added, "2"), added)
    }
  })

  it("tells values by what they mean: ids, not names; empty and absent alike", () => {
    const people = (name: string) =>
      ({ _tag: "People", people: [{ id: "1", name }], more: false }) as const
    assert.isTrue(isSameValue(people("Ana"), people("Ana M.")))
    assert.isTrue(isSameValue(null, { _tag: "Text", text: "" }))
    assert.isFalse(isSameValue(null, { _tag: "Number", number: 0 }))
  })
})

describe("the line about a target", () => {
  it("links an address of the web alone, its label as text", () => {
    const line = (label: string, url: string | null) => aboutLine({ label, url })
    assert.strictEqual(line("api!42", "https://x.dev/42"), "About [api!42](https://x.dev/42)")
    assert.strictEqual(line("a](b) <mention>", null), "About a\\](b) \\<mention\\>")
    assert.strictEqual(line("x", "javascript:alert(1)"), "About x")
    assert.strictEqual(line("x", "https://x.dev/(a)"), "About [x](https://x.dev/%28a%29)")
  })
})
