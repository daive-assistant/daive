import type { CatalogSchema, RecordType, TargetRef } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import type { Values } from "./items.ts"
import { listOf, pageOf } from "./layout.ts"
import { fieldAt, pathsOf, refsIn, shapesOf, widened, widenedItem } from "./paths.ts"
import type { StoreDocument } from "./store.ts"

const schema = (name: string, type: RecordType): CatalogSchema => ({
  name,
  plugin: "schemas",
  label: literal(name),
  description: "",
  type,
  source: "registered",
  mine: true,
  of: null,
})

const COMPANY: RecordType = {
  record: { name: "string", sector: { choice: ["health"] }, owner: { target: "schemas.person" } },
  about: { sector: { label: "Trade" } },
}
const PERSON: RecordType = { record: { name: "string", notes: "text" } }
const INVOICE: RecordType = {
  record: {
    number: "string",
    company: { target: "schemas.company" },
    lines: { list: { record: { label: "string", price: "number", tags: { list: "string" } } } },
    readers: { list: { target: "schemas.person" } },
    "a.b": "string",
    lost: { target: "schemas.gone" },
  },
}
const SHAPES = shapesOf([schema("schemas.company", COMPANY), schema("schemas.person", PERSON)])

const ref = (kind: string, id: string) => ({ kind: `schemas.${kind}`, id, label: id.toUpperCase() })
const HELD: Readonly<Record<string, Values>> = {
  acme: { name: "Acme", sector: "health", owner: ref("person", "ada") },
  ada: { name: "Ada" },
  bob: { name: "Bob" },
}
const related = ({ id }: TargetRef): Values | null => HELD[id] ?? null

const ITEM = {
  id: "1",
  createdAt: 0,
  updatedAt: 0,
  values: {
    number: "F1",
    "a.b": "own",
    company: ref("company", "acme"),
    readers: [ref("person", "ada"), ref("person", "bob"), ref("person", "zoe")],
    lines: [
      { label: "Hours", price: 10, tags: ["x", "y"] },
      { label: "Travel", price: 5, tags: ["z"] },
    ],
  },
}

describe("a path into what an item holds", () => {
  it("has the type and the words of what it leads to", () => {
    const at = (path: string) => fieldAt(INVOICE, path, SHAPES)
    assert.deepStrictEqual(at("company.sector"), {
      type: { choice: ["health"] },
      label: "Company › Trade",
    })
    assert.deepStrictEqual(at("company.owner.name"), {
      type: "string",
      label: "Company › Owner › Name",
    })
    // Through a list, and a list in it: one list of what each holds.
    assert.deepStrictEqual(at("lines.price")?.type, { list: "number" })
    assert.deepStrictEqual(at("lines.tags")?.type, { list: "string" })
    // A field of this very name is that field.
    assert.strictEqual(at("a.b")?.type, "string")
    for (const nowhere of ["number.x", "lost.name", "company.gone", "company.owner.name.x", ""]) {
      assert.isNull(at(nowhere), nowhere)
    }
  })

  it("is offered through objects and relations, never for ever", () => {
    const paths = pathsOf(INVOICE, SHAPES)
    assert.includeMembers(
      [...paths],
      ["company.name", "company.owner", "company.owner.name", "lines.label", "readers.notes"],
    )
    assert.isTrue(paths.every((path) => fieldAt(INVOICE, path, SHAPES) !== null))
    const loop = shapesOf([
      schema("schemas.node", { record: { up: { target: "schemas.node" }, name: "string" } }),
    ])
    const node = loop.get("schemas.node")?.type ?? { record: {} }
    assert.deepStrictEqual(
      [...pathsOf(node, loop)].toSorted(),
      ["up.name", "up.up", "up.up.name", "up.up.up"].toSorted(),
    )
  })

  it("reads what the items it goes through hold now", () => {
    const paths = [
      "company.sector",
      "company.owner.name",
      "lines.tags",
      "readers.name",
      "lost.name",
    ]
    const wide = widened(INVOICE, paths, SHAPES)
    const { values } = widenedItem(ITEM, INVOICE, wide, related)
    assert.deepStrictEqual(
      paths.map((path) => values[path]),
      // Zoe is not held here: nothing is made up of her.
      ["health", "Ada", ["x", "y", "z"], ["Ada", "Bob"], undefined],
    )
    assert.strictEqual(values["a.b"], "own")
  })

  it("says which items to read, further once the first ones are", () => {
    const ids = (known: typeof related) =>
      refsIn([ITEM], ["company.owner.name", "number"], known).map((one) => one.id)
    assert.deepStrictEqual(
      ids(() => null),
      ["acme"],
    )
    assert.deepStrictEqual(ids(related), ["acme", "ada"])
  })

  it("is a column of the list and a field of the page, of those I chose only", () => {
    const document: StoreDocument = {
      version: 1,
      title: "Invoices",
      description: "",
      singular: "Invoice",
      schema: "schemas.invoice",
      indexes: [],
      list: { layout: "table", columns: ["company.sector", "lines", "readers.notes", "gone.x"] },
      page: [{ fields: [{ field: "readers.notes" }, { field: "company.owner" }] }],
    }
    const wide = widened(
      INVOICE,
      ["company.sector", "readers.notes", "company.owner", "gone.x"],
      SHAPES,
    )
    // An object shows by its label; a long text is for the page.
    assert.deepStrictEqual(listOf(INVOICE, document, wide).columns, ["company.sector", "lines"])
    assert.deepStrictEqual(
      pageOf(INVOICE, document, wide)[0]?.fields.map(({ field }) => field),
      ["readers.notes", "company.owner"],
    )
    const { list: _list, page: _page, ...plain } = document
    assert.isTrue(listOf(INVOICE, plain, wide).columns.every((name) => name in INVOICE.record))
  })
})
