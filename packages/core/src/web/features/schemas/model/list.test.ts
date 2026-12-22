import { type CatalogSchema, literal, type SchemaEntry, type SchemaUse } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { ALL, countsOf, filterRows, glanceOf, holdersOf, MINE, rowsOf } from "./list.ts"

const entry = (name: string): SchemaEntry => ({
  name,
  document: {
    version: 1,
    name,
    label: name,
    description: "",
    schema: { list: { record: { severity: "string", at: { record: { line: "integer" } } } } },
  },
  issues: [],
  digest: name,
  file: `/schemas/${name}.json`,
})

const given = (name: string, plugin: string): CatalogSchema => ({
  name,
  plugin,
  label: literal(name),
  description: "",
  type: { choice: ["open", "merged"] },
  source: "function",
  of: null,
})

const rows = rowsOf(
  [entry("finding")],
  [
    given("zeta.one", "zeta"),
    given("acme.state", "acme"),
    { ...given("schemas.finding", "core"), mine: true },
  ],
  (plugin) => plugin,
)
const keys = (query: string, origin = ALL) =>
  filterRows(rows, query, origin, () => "").map((row) => row.key)

describe("the list of the schemas", () => {
  it("puts mine first, once, then each origin by its name", () => {
    assert.deepStrictEqual(keys(""), ["schemas.finding", "acme.state", "zeta.one"])
    assert.deepStrictEqual(
      [...countsOf(rows)],
      [
        [MINE, 1],
        ["acme", 1],
        ["zeta", 1],
      ],
    )
  })

  it("finds one by its fields, at any depth, its values and its origin", () => {
    assert.deepStrictEqual(keys("line severity"), ["schemas.finding"])
    assert.deepStrictEqual(keys("MERGED"), ["acme.state", "zeta.one"])
    assert.deepStrictEqual(keys("merged", "zeta"), ["zeta.one"])
    assert.deepStrictEqual(keys("merged", MINE), [])
  })

  it("tells the first parts of what a list holds, and how many are left out", () => {
    const { parts, more } = glanceOf({ list: { record: { a: "string", b: "url", c: "date" } } }, 2)
    assert.deepStrictEqual(parts, [
      { name: "a", type: "string" },
      { name: "b", type: "url" },
    ])
    assert.strictEqual(more, 1)
  })

  it("gathers the copies of one holder, those to update first", () => {
    const use = (key: string, at: string, state: SchemaUse["state"]): SchemaUse => ({
      key,
      holder: { _tag: "Schema", name: key },
      label: literal(key),
      href: null,
      side: "input",
      at,
      state,
    })
    const holders = holdersOf([
      use("a", "one", "same"),
      use("b", "one", "same"),
      use("b", "two", "behind"),
    ])
    assert.deepStrictEqual(
      holders.map(({ use: { key }, state, places }) => [key, state, places.length]),
      [
        ["b", "behind", 2],
        ["a", "same", 1],
      ],
    )
  })
})
