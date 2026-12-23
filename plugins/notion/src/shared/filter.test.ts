import { assert, describe, it } from "@effect/vitest"
import { filterOf, pageMatches, printPageFilter } from "./filter.ts"
import type { NotionPage } from "./model.ts"

const page: NotionPage = {
  id: "00000000-0000-4000-8000-000000000031",
  title: "Export as CSV",
  url: "https://app.notion.com/p/00000000000040008000000000000031",
  icon: null,
  source: "00000000-0000-4000-8000-000000000001",
  key: "TASK-31",
  status: "In progress",
  group: "doing",
  person: "Ana Diaz",
  due: "2026-12-22",
  properties: {
    pr: { _tag: "Options", options: ["High"] },
    rel: { _tag: "Relation", pages: ["00000000-0000-4000-8000-000000000040"], more: false },
  },
  editedAt: "2026-12-23T14:02:00.000Z",
}

const matches = (text: string, me: string | null = null): boolean | string => {
  const parsed = filterOf(text)
  return parsed._tag === "Ok" ? pageMatches(parsed.filter, page, me) : "error"
}

describe("the filter of a list of pages", () => {
  const cases: ReadonlyArray<readonly [string, boolean | string]> = [
    ["", true],
    ["csv", true],
    ["export  as", true],
    ["task-31", true],
    ["import", false],
    ["status:doing", true],
    ['status:"in progress"', true],
    ["status:todo", false],
    ['person:"ana diaz"', true],
    ["property:high", true],
    ["property:00000000", false],
    ["status:doing AND NOT key:TASK-40", true],
    ["status:done OR title:csv", true],
    ["team:ENG", "error"],
    ["(status:doing", "error"],
  ]
  for (const [text, expected] of cases) {
    it(`reads ${JSON.stringify(text)}`, () => {
      assert.strictEqual(matches(text), expected)
    })
  }

  it("knows me by my name in Notion", () => {
    assert.strictEqual(matches("person:me", "Ana Diaz"), true)
    assert.strictEqual(matches("person:me", "Bo"), false)
    assert.strictEqual(matches("person:me"), false)
  })

  it("is written back as it reads", () => {
    const parsed = filterOf("status:doing AND person:me")
    assert.strictEqual(parsed._tag, "Ok")
    if (parsed._tag === "Ok") {
      assert.strictEqual(printPageFilter(parsed.filter), "status:doing AND person:me")
    }
  })
})
