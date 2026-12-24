import type { RecordType } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { formOf, listOf, pageOf } from "./layout.ts"
import { type StoreDocument, storeIssues, storeNameOf, titleFieldOf } from "./store.ts"

const TYPE: RecordType = {
  record: {
    email: "string",
    name: "string",
    status: { choice: ["a", "b"] },
    notes: "markdown",
  },
  required: ["name", "status"],
}
const DOCUMENT: StoreDocument = {
  version: 1,
  title: "Contacts",
  description: "",
  singular: "Contact",
  schema: "schemas.contact",
  indexes: ["status"],
}
const fields = (sections: ReturnType<typeof formOf>) =>
  sections.map((one) => one.fields.map(({ field }) => field))

describe("a store", () => {
  it("is named after its title", () => {
    assert.strictEqual(storeNameOf("Clients & Léads"), "clients_leads")
    assert.strictEqual(storeNameOf("2026 — books!"), "books")
    assert.strictEqual(storeNameOf("日本"), "")
  })

  it("says what is wrong at its field", () => {
    const at = (document: StoreDocument, type: RecordType | null = TYPE) =>
      storeIssues(document, type).map((one) => one.at)
    assert.deepStrictEqual(at(DOCUMENT), [])
    assert.deepStrictEqual(at({ ...DOCUMENT, title: " " }, null), ["title", "schema"])
    assert.deepStrictEqual(at({ ...DOCUMENT, indexes: ["notes", "gone"] }), ["indexes"])
  })
})

describe("the layouts", () => {
  it("are made up from the schema", () => {
    assert.strictEqual(titleFieldOf(TYPE, DOCUMENT), "name")
    assert.deepStrictEqual(fields(formOf(TYPE, DOCUMENT)), [["email", "name", "status", "notes"]])
    assert.deepStrictEqual(fields(pageOf(TYPE, DOCUMENT)), [["notes"], ["email", "status"]])
    assert.deepStrictEqual(listOf(TYPE, DOCUMENT).columns, ["status", "email"])
  })

  it("follow the schema: what it lost goes, what it requires stays in the form", () => {
    const arranged: StoreDocument = {
      ...DOCUMENT,
      list: { layout: "cards", columns: ["gone", "email", "name", "notes"] },
      form: [{ title: "Who", fields: [{ field: "name" }, { field: "gone" }, { field: "name" }] }],
      page: [{ fields: [{ field: "gone" }] }],
    }
    assert.deepStrictEqual(fields(formOf(TYPE, arranged)), [["name"], ["status"]])
    assert.deepStrictEqual(pageOf(TYPE, arranged), [])
    assert.deepStrictEqual(listOf(TYPE, arranged).columns, ["email"])
  })
})
