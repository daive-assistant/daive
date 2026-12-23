import { assert, describe, it } from "@effect/vitest"
import type { FollowInput, FollowState, Looked, PropertyInfo } from "../../shared/index.ts"
import {
  addressOfFollow,
  choicesOf,
  extrasOf,
  groupCountsOf,
  nameOf,
  namesSame,
  propertiesOf,
  withLooked,
  withUse,
} from "./follow.ts"

const property = (id: string, type: string, groups: ReadonlyArray<string | null> = []) =>
  ({
    id,
    name: id,
    type,
    options: groups.map((group, index) => ({ name: `${index}`, group })),
  }) as PropertyInfo

const PROPERTIES = [
  property("title", "title"),
  property("state", "status", ["todo", "doing", "doing", "done"]),
  property("who", "people"),
  property("size", "number"),
]
const SOURCE = "11111111-1111-4111-8111-111111111111"
const DATABASE = "22222222-2222-4222-8222-222222222222"
const VIEW = "33333333-3333-4333-8333-333333333333"
const NONE = { status: null, person: null, due: null, key: null }

const looked = {
  _tag: "Database",
  title: "Tasks",
  sources: [{ id: SOURCE, title: "Tasks" }],
  source: { id: SOURCE, database: DATABASE, title: "Tasks", url: "", properties: PROPERTIES },
  views: [{ id: VIEW, name: "Mine" }],
  view: VIEW,
  filter: "whole",
  rows: { count: 3, more: false },
  use: { ...NONE, status: "state" },
  show: ["size"],
} as unknown as Extract<Looked, { readonly _tag: "Database" }>

const databaseOf = (form: FollowInput) => {
  if (form.what._tag !== "Database") throw new Error("not a database")
  return form.what
}

describe("the form of what I follow", () => {
  it("offers each use the properties of its type, and the rest beside", () => {
    assert.deepStrictEqual(
      choicesOf(PROPERTIES, "person").map((one) => one.id),
      ["who"],
    )
    assert.deepStrictEqual(
      extrasOf(PROPERTIES, ["state", null]).map((one) => one.id),
      ["who", "size"],
    )
  })

  it("counts the options of a status by group, unless it says none", () => {
    assert.deepStrictEqual(groupCountsOf(PROPERTIES[1]), { todo: 1, doing: 2, done: 1 })
    assert.strictEqual(groupCountsOf(property("s", "status", [null])), null)
    assert.strictEqual(groupCountsOf(undefined), null)
  })

  it("starts from what was found, under the name of its view", () => {
    const form = withLooked(looked, null, false)
    assert.strictEqual(form.name, "Mine")
    assert.strictEqual(form.id, null)
    assert.strictEqual(databaseOf(form).use.status, "state")
    assert.strictEqual(nameOf({ ...looked, view: null }), "Tasks")
  })

  it("keeps my choices for another view of the same source, and drops them for another source", () => {
    const mine = withUse({ ...withLooked(looked, null, false), name: "My tasks" }, "person", "who")
    const other = withLooked({ ...looked, view: null }, mine, true)
    assert.strictEqual(other.name, "My tasks")
    assert.strictEqual(databaseOf(other).use.person, "who")
    const elsewhere = withLooked(
      { ...looked, source: { ...looked.source, id: DATABASE } } as Looked,
      mine,
      false,
    )
    assert.strictEqual(databaseOf(elsewhere).use.person, null)
  })

  it("does not show twice what a use shows", () => {
    const form = withUse(withLooked(looked, null, false), "person", "size")
    assert.deepStrictEqual(databaseOf(form).show, [])
  })

  it("finds the address back with its view", () => {
    const state = {
      follow: { what: { ...databaseOf(withLooked(looked, null, false)) } },
      database: looked.source,
    } as unknown as FollowState
    const address = addressOfFollow(state)
    assert.isTrue(address?.endsWith(`?v=${VIEW.replaceAll("-", "")}`))
    assert.isTrue(address?.includes(DATABASE.replaceAll("-", "")))
    assert.strictEqual(addressOfFollow({ ...state, database: null }), null)
  })

  it("knows no property of a database never read, nor by another one", () => {
    const what = databaseOf(withLooked(looked, null, false))
    assert.isNull(propertiesOf(what, null, null))
    assert.isNull(propertiesOf(what, null, { ...looked.source, id: "other" }))
    assert.strictEqual(propertiesOf(what, null, looked.source), PROPERTIES)
    assert.strictEqual(propertiesOf(what, looked, null), PROPERTIES)
  })

  it("names the same thing through another view, never another source", () => {
    const what = databaseOf(withLooked(looked, null, false))
    assert.isTrue(namesSame(what, { ...what, view: null }))
    assert.isFalse(namesSame(what, { ...what, source: "other" }))
    assert.isFalse(namesSame(what, { _tag: "Page", page: SOURCE }))
  })
})
