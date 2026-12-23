import { assert, describe, it } from "@effect/vitest"
import { addressOf, idOf, parseAddress, parsePage } from "./address.ts"

const HEX = "248104cd1f0a4b6c8d9e0f1a2b3c4d5e"
const ID = "248104cd-1f0a-4b6c-8d9e-0f1a2b3c4d5e"
const VIEW_HEX = "a3f1000000004000800000000000000a"
const VIEW = "a3f10000-0000-4000-8000-00000000000a"

describe("the addresses of Notion", () => {
  const read: ReadonlyArray<readonly [string, string, string, string | null]> = [
    ["a page", `https://app.notion.com/p/Export-as-CSV-${HEX}`, ID, null],
    ["an untitled page", `https://app.notion.com/p/${HEX}`, ID, null],
    ["a page in a workspace", `https://www.notion.so/acme/Export-as-CSV-${HEX}`, ID, null],
    ["the short host", `https://notion.so/${HEX}`, ID, null],
    ["a published site", `https://acme-docs.notion.site/Handbook-${HEX}`, ID, null],
    ["a view of a database", `https://app.notion.com/p/Sprint-${HEX}?v=${VIEW_HEX}`, ID, VIEW],
    ["an id with its dashes", `https://www.notion.so/Export-${ID}`, ID, null],
    ["upper case", `https://app.notion.com/p/${HEX.toUpperCase()}`, ID, null],
    ["a trailing slash", `https://app.notion.com/p/${HEX}/`, ID, null],
    ["a block of the page", `https://app.notion.com/p/${HEX}?pvs=4#${VIEW_HEX}`, ID, null],
    ["an encoded title", `https://app.notion.com/p/Caf%C3%A9-${HEX}`, ID, null],
    ["a title that ends like an id", `https://app.notion.com/p/Cafe-${HEX}`, ID, null],
    ["spaces around", `  https://app.notion.com/p/${HEX}\n`, ID, null],
    ["a view that is not one", `https://app.notion.com/p/${HEX}?v=soon`, ID, null],
    [
      "a page over a database",
      `https://app.notion.com/p/${VIEW_HEX}?v=${VIEW_HEX}&p=${HEX}`,
      ID,
      null,
    ],
  ]
  for (const [name, text, id, view] of read) {
    it(`reads ${name}`, () => {
      assert.deepStrictEqual(parseAddress(text), { id, view })
    })
  }

  const refused: ReadonlyArray<readonly [string, string]> = [
    ["another site", `https://example.com/p/${HEX}`],
    ["a site that ends alike", `https://evilnotion.so/${HEX}`],
    ["a host that starts alike", `https://app.notion.com.example.com/p/${HEX}`],
    ["the bare domain of the sites", `https://notion.site/${HEX}`],
    ["a site under a site", `https://a.b.notion.site/${HEX}`],
    ["plain http", `http://app.notion.com/p/${HEX}`],
    ["a port", `https://app.notion.com:8443/p/${HEX}`],
    ["a user", `https://me@app.notion.com/p/${HEX}`],
    ["no id", "https://app.notion.com/login"],
    ["an id too short", `https://app.notion.com/p/${HEX.slice(1)}`],
    ["an id too long", `https://app.notion.com/p/${HEX}0`],
    ["an id before the end", `https://app.notion.com/${HEX}/settings`],
    ["a sentence", `see https://app.notion.com/p/${HEX}`],
    ["nothing", ""],
  ]
  for (const [name, text] of refused) {
    it(`does not read ${name}`, () => {
      assert.isNull(parseAddress(text))
    })
  }

  it("reads an id, with or without its dashes", () => {
    assert.strictEqual(idOf(HEX), ID)
    assert.strictEqual(idOf(` ${ID} `), ID)
    assert.isNull(idOf("TASK-31"))
    assert.isNull(idOf(""))
  })

  it("reads a page by its id or its address, and writes one it can read", () => {
    assert.strictEqual(parsePage(HEX), ID)
    assert.strictEqual(parsePage(addressOf(ID)), ID)
    assert.isNull(parsePage("TASK-31"))
  })
})
