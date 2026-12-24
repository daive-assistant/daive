import type { RecordType } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import type { Item, Values } from "../../shared/items.ts"
import { EVERYTHING, type ItemsQuery } from "../../shared/query.ts"
import { filtersFor, indexesOf, indexItems, runQuery } from "./query.ts"

const TYPE: RecordType = {
  record: {
    name: "string",
    status: { choice: ["lead", "active", "gone"] },
    tags: { list: "string" },
    since: "date",
    age: "integer",
    notes: "markdown",
  },
  required: ["name"],
}
const DOCUMENT = { indexes: ["status", "tags", "since", "age", "notes", "lost"] }

const item = (id: string, values: Values, at = 0): Item => ({
  id,
  createdAt: at,
  updatedAt: at,
  values,
})
const ITEMS = new Map(
  [
    item("a", { name: "Zoé", status: "active", tags: ["x", "y"], since: "2026-01-05", age: 9 }, 1),
    item("b", { name: "bob", status: "lead", tags: ["x"], since: "2026-02-01", age: 10 }, 2),
    item("c", { name: "Carl", status: "active", notes: "Knows Zoe" }, 3),
    item("d", { status: "old" }, 4),
  ].map((one) => [one.id, one]),
)
const index = indexItems(ITEMS, TYPE, DOCUMENT)
const ask = (query: Partial<ItemsQuery>) => runQuery(ITEMS, index, { ...EVERYTHING, ...query })
const ids = (query: Partial<ItemsQuery>) => ask(query).items.map((one) => one.id)

describe("the indexes of a store", () => {
  it("are those the schema still has, and a filter can read", () => {
    assert.deepStrictEqual(indexesOf(TYPE, DOCUMENT), ["status", "tags", "since", "age"])
  })
})

describe("a query", () => {
  it("gives the last changed first, or the order asked, what holds nothing last", () => {
    assert.deepStrictEqual(ids({}), ["d", "c", "b", "a"])
    assert.deepStrictEqual(ids({ sort: { field: "name" } }), ["b", "c", "a", "d"])
    assert.deepStrictEqual(ids({ sort: { field: "age", descending: true } }), ["b", "a", "d", "c"])
    // A choice follows its schema, not the alphabet.
    assert.deepStrictEqual(
      ids({ sort: { field: "status" }, filters: [{ field: "status", in: ["lead", "active"] }] }),
      ["b", "c", "a"],
    )
  })

  it("searches every word in every field, whatever the accents", () => {
    assert.deepStrictEqual(ids({ search: "ZOE" }), ["c", "a"])
    assert.deepStrictEqual(ids({ search: "zoe carl" }), ["c"])
  })

  it("filters by values, a list by any of its own, and by range, both ends counted", () => {
    assert.deepStrictEqual(ids({ filters: [{ field: "tags", in: ["y", "z"] }] }), ["a"])
    assert.deepStrictEqual(ids({ filters: [{ field: "age", from: "9", to: "9" }] }), ["a"])
    assert.deepStrictEqual(ids({ filters: [{ field: "since", from: "2026-02" }] }), ["b"])
    assert.deepStrictEqual(ids({ filters: filtersFor(TYPE, { status: "active", age: 9 }) }), ["a"])
  })

  it("counts what each value would give beside the other filters", () => {
    const { facets, total, all } = ask({ filters: [{ field: "status", in: ["lead"] }] })
    assert.deepStrictEqual([total, all], [1, 4])
    assert.deepStrictEqual(
      facets.status?.map(({ key, count }) => [key, count]),
      [
        ["lead", 1],
        ["active", 2],
        ["gone", 0],
        ["old", 1],
      ],
    )
    assert.deepStrictEqual(
      facets.tags?.map(({ key, count }) => [key, count]),
      [
        ["x", 1],
        ["y", 0],
      ],
    )
    assert.isUndefined(facets.age)
  })

  it("tells the items the schema no longer fits, and gives them alone", () => {
    assert.strictEqual(ask({}).unfit, 1)
    assert.deepStrictEqual(ids({ unfit: true }), ["d"])
  })

  it("gives a page at a time", () => {
    const { items, total } = ask({ offset: 1, limit: 2 })
    assert.deepStrictEqual([items.map((one) => one.id), total], [["c", "b"], 4])
  })
})
