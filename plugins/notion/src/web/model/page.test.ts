import { assert, describe, it } from "@effect/vitest"
import type { DatabaseInfo, NotionPage } from "../../shared/index.ts"
import { filterOf } from "../../shared/index.ts"
import { notionHref, once, otherValuesOf, paletteFilterOf, startsOne } from "./page.ts"

const ID = "11111111-1111-4111-8111-111111111111"
const page = {
  id: ID,
  properties: { a: { _tag: "Text", text: "x" }, b: { _tag: "Checkbox", checked: true } },
} as unknown as NotionPage
const database = {
  properties: ["b", "gone", "a"].map((id) => ({ id, name: id, type: "text", options: [] })),
} as unknown as DatabaseInfo

describe("a page beside its title", () => {
  it("opens in Notion at an address of the web, and at no other", () => {
    assert.strictEqual(
      notionHref({ id: ID, url: "https://www.notion.so/x" }),
      "https://www.notion.so/x",
    )
    assert.isTrue(notionHref({ id: ID, url: "javascript:alert(1)" }).startsWith("https://"))
  })

  it("names its values in the order of its database, those said already left out", () => {
    const ids = (said: ReadonlyArray<string | null>) =>
      otherValuesOf(page, database, said).map((one) => one.property.id)
    assert.deepStrictEqual(ids([null]), ["b", "a"])
    assert.deepStrictEqual(ids(["b"]), ["a"])
    assert.deepStrictEqual(otherValuesOf(page, null, []), [])
  })
})

describe("the palette", () => {
  it("looks for words, whatever they hold", () => {
    assert.strictEqual(paletteFilterOf('  a "b" \\ c '), 'title:"a b c" OR key:"a b c"')
    for (const query of ["status:doing AND (", '"', "NOT x", "TASK-1"])
      assert.strictEqual(filterOf(paletteFilterOf(query))._tag, "Ok")
  })

  it("offers a command from two letters on, and an item once", () => {
    assert.isFalse(startsOne("n", ["new note"]))
    assert.isTrue(startsOne("New n", ["new note"]))
    assert.deepStrictEqual(
      once([
        { key: "a", n: 1 },
        { key: "b", n: 2 },
        { key: "a", n: 3 },
      ]),
      [
        { key: "a", n: 1 },
        { key: "b", n: 2 },
      ],
    )
  })
})
