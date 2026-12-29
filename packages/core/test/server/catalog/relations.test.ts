import type { DeclaredStore, TargetSummary } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  itemsOfRows,
  namedItem,
  rowsNamed,
  searched,
} from "../../../src/server/catalog/domain/relations.ts"

const item = (id: string, label: string, title = label): TargetSummary => ({
  ref: { kind: "schemas.person", id },
  label,
  title,
  url: null,
  href: null,
  stages: [],
})
const ALL = [
  item("1", "Bruno Keller"),
  item("2", "Léa Moreau"),
  item("3", "Moreau Ada"),
  item("4", "Ada"),
  item("5", "Ada"),
]
const ids = (found: ReadonlyArray<TargetSummary>) => found.map((one) => one.ref.id)

describe("the items a relation offers", () => {
  it("hold every word asked, those that start with them first", () => {
    assert.deepStrictEqual(ids(searched(ALL, "")), ["1", "2", "3", "4", "5"])
    assert.deepStrictEqual(ids(searched(ALL, "moreau")), ["3", "2"])
    assert.deepStrictEqual(ids(searched(ALL, " lea  mor ")), ["2"])
    assert.deepStrictEqual(ids(searched(ALL, "nobody")), [])
  })

  it("are named by their key, else by a label only one has", () => {
    assert.strictEqual(namedItem(ALL, "4")?.ref.id, "4")
    assert.strictEqual(namedItem(ALL, "lea moreau")?.ref.id, "2")
    assert.isNull(namedItem(ALL, "Ada"))
    assert.isNull(namedItem(ALL, " "))
  })
})

describe("the rows of a store", () => {
  const STORE: DeclaredStore = {
    plugin: "forge",
    kinds: [
      {
        kind: "forge.project",
        id: "string",
        fields: { name: "string", stars: "number" },
      },
    ],
    sources: [],
  }

  it("are found by the name of their schema", () => {
    assert.strictEqual(rowsNamed("forge.project.row", [STORE])?.kind, "project")
    assert.isNull(rowsNamed("forge.project", [STORE]))
    assert.isNull(rowsNamed("forge.gone.row", [STORE]))
  })

  it("are items by their id, called by their name, with what their kind declares alone", () => {
    const rows = [
      { id: "7", data: { name: "api", stars: 3, secret: "x" } },
      { id: "8", data: { name: "web" } },
    ] as unknown as Parameters<typeof itemsOfRows>[2]
    const items = itemsOfRows("forge.project.row", STORE, rows)
    assert.deepStrictEqual(
      items.map(({ target, values }) => [target.ref.id, target.label, values]),
      [
        ["7", "api", { id: "7", name: "api", stars: 3 }],
        ["8", "web", { id: "8", name: "web" }],
      ],
    )
  })

  it("are known by the key and called by the label their plugin says, by their id without a value", () => {
    const [project] = STORE.kinds
    assert.isDefined(project)
    const store: DeclaredStore = {
      ...STORE,
      kinds: [
        {
          ...project,
          fields: { name: "string", path: "string" },
          keyField: "path",
          labelField: "path",
        },
      ],
    }
    const rows = [
      { id: "7", data: { name: "api", path: "team/api" } },
      { id: "8", data: { name: "web" } },
    ] as unknown as Parameters<typeof itemsOfRows>[2]
    assert.deepStrictEqual(
      itemsOfRows("forge.project.row", store, rows).map(({ target }) => [
        target.ref.id,
        target.label,
      ]),
      [
        ["team/api", "team/api"],
        ["8", "8"],
      ],
    )
  })
})
