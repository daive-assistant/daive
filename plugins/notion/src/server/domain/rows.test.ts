import type { Row } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import type { FollowedDatabase, FollowUse } from "../../shared/index.ts"
import { type PageRow, pageOf, pageRowOf, propertiesOf, textRowOf } from "./rows.ts"

const ROW: PageRow = {
  id: "00000000-0000-4000-8000-000000000031",
  title: "Export as CSV",
  url: "https://app.notion.com/p/00000000000040008000000000000031",
  icon: null,
  source: "src",
  editedAt: "2026-12-23T14:02:00.000Z",
  locked: false,
  properties: {
    id: { _tag: "Text", text: "TASK-31" },
    st: { _tag: "Status", name: "In review", group: "doing" },
    who: { _tag: "People", people: [{ id: "u1", name: "Ana" }], more: false },
    qa: { _tag: "People", people: [], more: false },
    due: { _tag: "Date", start: "2026-12-22", end: null },
  },
}

const use = (more: Partial<FollowUse> = {}): FollowUse => ({
  status: "st",
  person: "who",
  due: "due",
  key: "id",
  ...more,
})

describe("a page as what I follow shows it", () => {
  it("gives the four properties their meaning", () => {
    const { key, status, group, person, due } = pageOf(ROW, use())
    assert.deepStrictEqual(
      { key, status, group, person, due },
      { key: "TASK-31", status: "In review", group: "doing", person: "Ana", due: "2026-12-22" },
    )
  })

  it("has none of them without a use, with an empty value, or with one of another type", () => {
    assert.isNull(pageOf(ROW).key)
    assert.isNull(pageOf(ROW, use({ person: "qa" })).person)
    assert.isNull(pageOf(ROW, use({ status: "due", key: "gone" })).group)
    assert.isNull(pageOf(ROW, use({ key: "gone" })).key)
  })
})

describe("the properties read of a source", () => {
  const database = (
    source: string,
    show: ReadonlyArray<string>,
    one = use(),
  ): FollowedDatabase => ({
    _tag: "Database",
    source,
    view: null,
    use: one,
    show,
    notes: false,
  })

  it("are the same for every view I follow of it", () => {
    const follows = [
      database("src", ["pr"]),
      database("src", ["team"], use({ due: null })),
      database("other", ["x"]),
    ]
    assert.deepStrictEqual(propertiesOf("src", follows), ["due", "id", "pr", "st", "team", "who"])
  })
})

describe("the rows of the store", () => {
  const stored = (data: Readonly<Record<string, unknown>>): Row => ({
    id: ROW.id,
    data,
    fetchedAt: 42,
  })

  it("are read back, and one of another shape is left to the next read", () => {
    assert.deepStrictEqual(pageRowOf(stored({ ...ROW })), ROW)
    assert.isNull(pageRowOf(stored({ id: ROW.id })))
  })

  it("say when a text was read", () => {
    const text = { id: ROW.id, markdown: "# Hi", truncated: false, notShown: 0, comments: [] }
    assert.strictEqual(textRowOf(stored(text))?.readAt, 42)
  })
})
