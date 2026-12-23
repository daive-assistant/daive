import type { Row } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import type { FollowedDatabase, FollowUse } from "../../shared/index.ts"
import { type PageRow, pageOf, pageRowFrom, pageRowOf, propertiesOf, textRowOf } from "./rows.ts"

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
    // Notion may name nobody.
    const nameless: PageRow = {
      ...ROW,
      properties: { who: { _tag: "People", people: [{ id: "u1", name: "" }], more: false } },
    }
    assert.isNull(pageOf(nameless, use()).person)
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

describe("a page as Notion gives it", () => {
  const RAW = {
    object: "page",
    id: ROW.id,
    last_edited_time: ROW.editedAt,
    icon: { type: "emoji", emoji: "📄" },
    parent: { type: "data_source_id", data_source_id: "src", database_id: "db" },
    in_trash: false,
    is_locked: true,
    properties: {
      Name: {
        id: "title",
        type: "title",
        title: [{ plain_text: "Export " }, { plain_text: "CSV" }],
      },
      Status: { id: "st", type: "status", status: { id: "2", name: "In review" } },
      Priority: { id: "pr", type: "select", select: { name: "High" } },
    },
    url: ROW.url,
  }
  const DATABASE = {
    id: "src",
    database: "db",
    title: "Tasks",
    url: "",
    properties: [
      {
        id: "st",
        name: "Status",
        type: "status",
        options: [{ name: "In review", group: "doing" as const }],
      },
    ],
  }

  it("is kept with the properties asked for, by id, and its title whatever they are", () => {
    assert.deepStrictEqual(pageRowFrom(RAW, DATABASE, ["st"]), {
      id: ROW.id,
      title: "Export CSV",
      url: ROW.url,
      icon: "📄",
      source: "src",
      editedAt: ROW.editedAt,
      locked: true,
      properties: { st: { _tag: "Status", name: "In review", group: "doing" } },
    })
    assert.sameMembers(Object.keys(pageRowFrom(RAW, null)?.properties ?? {}), ["title", "st", "pr"])
  })

  it("has no source when it is alone, and never an image", () => {
    const alone = pageRowFrom(
      {
        ...RAW,
        parent: { type: "page_id", page_id: "p" },
        icon: { type: "file", file: { url: "https://example.com/a.png" } },
      },
      null,
    )
    assert.isNull(alone?.source)
    assert.isNull(alone?.icon)
  })

  it("is null in the trash, for a source, and for a page given in part", () => {
    assert.isNull(pageRowFrom({ ...RAW, in_trash: true }, null))
    assert.isNull(pageRowFrom({ ...RAW, object: "data_source" }, null))
    assert.isNull(pageRowFrom({ object: "page", id: ROW.id }, null))
    assert.isNull(pageRowFrom(null, null))
  })
})
