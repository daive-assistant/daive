import { assert, describe, it } from "@effect/vitest"
import type { Follow, FollowState, NotionPage, PageItem, PagesPage } from "../../shared/index.ts"
import { groupOf, noticeOf, placeOf, shownOf } from "./list.ts"

const item = (id: string, group: NotionPage["group"], drifted = false): PageItem => ({
  page: {
    id,
    title: id,
    url: "",
    icon: null,
    source: "s",
    key: null,
    status: null,
    group,
    person: null,
    due: null,
    properties: {},
    editedAt: 0,
  } as unknown as NotionPage,
  activity: null,
  drifted,
})
const pageOf = (items: ReadonlyArray<PageItem>, done = 0): Pick<PagesPage, "items" | "counts"> => ({
  items,
  counts: { todo: 0, doing: 0, done, none: 0 },
})
const idsOf = (rows: ReadonlyArray<PageItem>) => rows.map((one) => one.page.id)

const stateOf = (id: string, database = true): FollowState => ({
  follow: {
    id,
    name: id,
    what: database
      ? {
          _tag: "Database",
          source: id,
          view: null,
          use: { status: null, person: null, due: null, key: null },
          show: [],
          notes: false,
        }
      : { _tag: "Page", page: id },
    workspace: null,
    outside: false,
  } as unknown as Follow,
  database: null,
  icon: null,
  rows: 0,
  reading: false,
  cut: false,
  readAt: null,
  failure: null,
  gone: [],
})

describe("the rows of a database", () => {
  const rows = [
    item("changed", "done", true),
    item("todo", "todo"),
    item("doing", "doing"),
    item("none", null),
    item("done", "done"),
  ]

  it("puts what changed first, then what I am on, and folds what is done", () => {
    const shown = shownOf(pageOf(rows, 2), { byStatus: true, done: false })
    assert.deepStrictEqual(idsOf(shown.rows), ["changed", "doing", "todo", "none"])
    assert.strictEqual(shown.folded, 1)
    assert.strictEqual(groupOf(rows[0] as PageItem), "drifted")
  })

  it("counts those done that the list does not hold", () => {
    assert.strictEqual(shownOf(pageOf(rows, 900), { byStatus: true, done: false }).folded, 899)
  })

  it("shows what is done when I ask, or when nothing else is", () => {
    const asked = shownOf(pageOf(rows, 2), { byStatus: true, done: true })
    assert.deepStrictEqual(idsOf(asked.rows).at(-1), "done")
    const only = shownOf(pageOf([item("done", "done")], 1), { byStatus: true, done: false })
    assert.deepStrictEqual([idsOf(only.rows), only.folded], [["done"], 0])
  })

  it("keeps the order of the server without a status", () => {
    const shown = shownOf(pageOf(rows), { byStatus: false, done: false })
    assert.deepStrictEqual(idsOf(shown.rows), idsOf(rows))
  })
})

describe("the database shown", () => {
  const followed = [stateOf("page", false), stateOf("a"), stateOf("b")]

  it("is the one asked for, or the first", () => {
    const named = placeOf(followed, "b")
    const first = placeOf(followed, null)
    assert.strictEqual(named._tag === "Database" ? named.state.follow.id : null, "b")
    assert.strictEqual(first._tag === "Database" ? first.state.follow.id : null, "a")
  })

  it("says when it is gone, and when there is none", () => {
    assert.strictEqual(placeOf(followed, "z")._tag, "Missing")
    assert.strictEqual(placeOf([stateOf("page", false)], null)._tag, "None")
  })
})

describe("why a read failed", () => {
  const failure = { kind: "limited", message: { literal: "x" }, nextAt: 9000 } as const

  it("says when a limited read starts again, never in no time", () => {
    assert.deepStrictEqual(noticeOf(failure, null, 5000), { _tag: "Limited", inMs: 4000 })
    assert.deepStrictEqual(noticeOf(failure, null, 9500), { _tag: "Limited", inMs: 1000 })
  })

  it("says from when what is shown is", () => {
    assert.deepStrictEqual(noticeOf({ ...failure, kind: "unreachable" }, 42, 0), {
      _tag: "Offline",
      at: 42,
    })
  })
})
