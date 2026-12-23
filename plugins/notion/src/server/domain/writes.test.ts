import { assert, describe, it } from "@effect/vitest"
import { NEVER_SENT, type NotionWrite, requestOf, WRITE_ROUTES } from "./writes.ts"

const PAGE = "00000000-0000-4000-8000-000000000031"
const OTHER = "00000000-0000-4000-8000-000000000032"

const create = (more: Partial<Extract<NotionWrite, { _tag: "Create" }>> = {}) =>
  requestOf({
    _tag: "Create",
    parent: { _tag: "Source", source: PAGE },
    title: "Export",
    properties: {},
    text: "Hello",
    quiet: true,
    ...more,
  })
const set = (properties: Readonly<Record<string, unknown>>, quiet = true) =>
  requestOf({ _tag: "Properties", page: PAGE, properties, quiet })

describe("the closed list of routes", () => {
  it("creates, edits a text, sets properties and comments, and nothing else", () => {
    assert.deepStrictEqual(
      Object.values(WRITE_ROUTES).map(({ method, path }) => `${method} ${path}`),
      [
        "POST /v1/pages",
        "PATCH /v1/pages/{id}/markdown",
        "PATCH /v1/pages/{id}",
        "POST /v1/comments",
      ],
    )
  })
})

describe("the request of a write", () => {
  it("creates a row, quietly", () => {
    assert.deepStrictEqual(create({ properties: { "%3Ab": { number: 3 } } }), {
      route: "createPage",
      method: "POST",
      path: "/v1/pages",
      body: {
        parent: { type: "data_source_id", data_source_id: PAGE },
        properties: { "%3Ab": { number: 3 }, title: { title: [{ text: { content: "Export" } }] } },
        markdown: "Hello",
        notifications: { mode: "silent" },
      },
    })
  })

  it("creates a page under another, with no text, as Notion usually tells it", () => {
    assert.deepStrictEqual(
      create({ parent: { _tag: "Page", page: OTHER }, text: "", quiet: false })?.body,
      {
        parent: { type: "page_id", page_id: OTHER },
        properties: { title: { title: [{ text: { content: "Export" } }] } },
      },
    )
  })

  it("cuts a long title in pieces Notion takes, never in the middle of a character", () => {
    const title = `${"a".repeat(1999)}😀${"b".repeat(2000)}`
    const made = create({ title })?.body.properties as {
      title: { title: ReadonlyArray<{ text: { content: string } }> }
    }
    const pieces = made.title.title.map(({ text }) => text.content)
    assert.isTrue(pieces.every((piece) => piece.length <= 2000 && !/[\ud800-\udbff]$/.test(piece)))
    assert.strictEqual(pieces.join(""), title)
  })

  it("replaces one place, and never says to replace every match", () => {
    assert.deepStrictEqual(
      requestOf({ _tag: "Replace", page: PAGE.replaceAll("-", ""), old: "a", new: "b" }),
      {
        route: "editText",
        method: "PATCH",
        path: `/v1/pages/${PAGE}/markdown`,
        body: {
          type: "update_content",
          update_content: { content_updates: [{ old_str: "a", new_str: "b" }] },
        },
      },
    )
    assert.isNotNull(requestOf({ _tag: "Replace", page: PAGE, old: "a", new: "" }))
  })

  it("inserts at the end, or after a heading", () => {
    const insert = (after: string | null) =>
      requestOf({ _tag: "Insert", page: PAGE, text: "- a", after })?.body
    assert.deepStrictEqual(insert(null), {
      type: "insert_content",
      insert_content: { content: "- a", position: { type: "end" } },
    })
    assert.deepStrictEqual(insert("## Decisions"), {
      type: "insert_content",
      insert_content: {
        content: "- a",
        position: { type: "after_content", anchor: "## Decisions" },
      },
    })
  })

  it("sets properties alone", () => {
    assert.deepStrictEqual(set({ st: { status: { name: "Done" } } }), {
      route: "setProperties",
      method: "PATCH",
      path: `/v1/pages/${PAGE}`,
      body: {
        properties: { st: { status: { name: "Done" } } },
        notifications: { mode: "silent" },
      },
    })
    assert.deepStrictEqual(set({ who: { type: "people", people: [] } }, false)?.body, {
      properties: { who: { type: "people", people: [] } },
    })
  })

  it("comments on the page, or in a thread", () => {
    const comment = (discussion: string | null) =>
      requestOf({ _tag: "Comment", page: PAGE, text: "Hi", discussion })
    assert.deepStrictEqual(comment(null), {
      route: "comment",
      method: "POST",
      path: "/v1/comments",
      body: { parent: { page_id: PAGE }, markdown: "Hi" },
    })
    assert.deepStrictEqual(comment(OTHER)?.body, { discussion_id: OTHER, markdown: "Hi" })
    assert.isNull(comment("thread"))
  })
})

describe("what is not sent", () => {
  it("nothing on an id that is not one, which could name another route", () => {
    for (const id of ["", "31", `${PAGE}/move`, `../users/${PAGE}`, `${PAGE}?x=1`]) {
      assert.isNull(requestOf({ _tag: "Replace", page: id, old: "a", new: "b" }), id)
      assert.isNull(requestOf({ _tag: "Insert", page: id, text: "a", after: null }), id)
      assert.isNull(requestOf({ _tag: "Comment", page: id, text: "a", discussion: null }), id)
      assert.isNull(
        requestOf({ _tag: "Properties", page: id, properties: { a: { number: 1 } }, quiet: true }),
        id,
      )
      assert.isNull(create({ parent: { _tag: "Page", page: id } }), id)
      assert.isNull(create({ parent: { _tag: "Source", source: id } }), id)
    }
  })

  it("nothing that writes nothing", () => {
    assert.isNull(set({}))
    assert.isNull(requestOf({ _tag: "Replace", page: PAGE, old: "", new: "b" }))
    assert.isNull(requestOf({ _tag: "Insert", page: PAGE, text: "", after: null }))
    assert.isNull(requestOf({ _tag: "Insert", page: PAGE, text: "a", after: "" }))
    assert.isNull(requestOf({ _tag: "Comment", page: PAGE, text: "", discussion: null }))
  })

  it("no field that may never leave, at any depth", () => {
    for (const field of NEVER_SENT) {
      assert.isNull(set({ [field]: { checkbox: true } }), field)
      assert.isNull(set({ a: { [field]: true } }), field)
      assert.isNull(set({ a: { relation: [{ id: OTHER, deeper: [{ [field]: true }] }] } }), field)
      assert.isNull(create({ properties: { a: { select: { [field]: true } } } }), field)
    }
  })

  it("a text that only names such a field leaves", () => {
    assert.isNotNull(create({ text: "Set in_trash, never replace_content" }))
    assert.isNotNull(set({ a: { rich_text: [{ text: { content: "is_locked" } }] } }))
  })

  it("no property whose value says anything but itself", () => {
    for (const value of [
      null,
      "Done",
      [],
      {},
      { parent: { page_id: OTHER } },
      { number: 1, parent: { page_id: OTHER } },
      { number: 1, checkbox: true },
      { type: "number", checkbox: true },
      { formula: { expression: "1" } },
      { files: [] },
    ]) {
      assert.isNull(set({ a: value }), JSON.stringify(value))
      assert.isNull(create({ properties: { a: value } }), JSON.stringify(value))
    }
    assert.isNull(create({ properties: { title: { title: [] } } }), "the title is said apart")
  })
})
