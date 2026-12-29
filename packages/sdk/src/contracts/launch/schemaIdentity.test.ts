import { describe, expect, it } from "vitest"
import type { RecordType } from "../values/FieldType.ts"
import { literal } from "../values/Text.ts"
import type { CatalogSchema } from "./namedSchemas.ts"
import {
  identityOf,
  identityText,
  keyFieldsOf,
  labelFieldsOf,
  relatableSchemas,
} from "./schemaIdentity.ts"

const CONTACT: RecordType = {
  record: {
    email: "string",
    number: "integer",
    nick: "string",
    name: "string",
    notes: "markdown",
    born: "date",
    tags: { list: "string" },
  },
  required: ["email", "number", "notes", "born", "tags"],
}
const schema = (patch: Partial<CatalogSchema> = {}): CatalogSchema => ({
  name: "schemas.contact",
  plugin: "schemas",
  label: literal("Contact"),
  description: "",
  type: CONTACT,
  source: "registered",
  of: null,
  ...patch,
})

describe("the key and the label of a schema", () => {
  it("can be a line each item has, and a line", () => {
    expect(keyFieldsOf(CONTACT)).toEqual(["email", "number"])
    expect(labelFieldsOf(CONTACT)).toEqual(["email", "number", "nick", "name", "born"])
  })

  it("are those it says, else Daive's id and the field that names best", () => {
    expect(identityOf(schema())).toEqual({ key: null, label: "name" })
    expect(identityOf(schema({ keyField: "email", labelField: "nick" }))).toEqual({
      key: "email",
      label: "nick",
    })
    // A field that went is not one.
    expect(identityOf(schema({ keyField: "gone", labelField: "gone" }))).toEqual({
      key: null,
      label: "name",
    })
  })

  it("of a row are those its plugin says, else its id and the field that names best", () => {
    const row = (patch: Partial<CatalogSchema> = {}) =>
      schema({
        source: "row",
        type: { record: { id: "string", isMe: "boolean", login: "string" }, required: ["id"] },
        ...patch,
      })
    expect(identityOf(row())).toEqual({ key: "id", label: "login" })
    expect(identityOf(row({ keyField: "login", labelField: "login" }))).toEqual({
      key: "login",
      label: "login",
    })
    expect(identityOf(row({ type: { record: { id: "string" }, required: ["id"] } }))).toEqual({
      key: "id",
      label: "id",
    })
  })

  it("are read on one line, nothing being none", () => {
    expect(identityText("a\n b")).toBe("a b")
    expect(identityText(12, "integer")).toBe("12")
    expect(identityText("  ")).toBeNull()
    expect(identityText(undefined)).toBeNull()
  })
})

describe("what a relation can point to", () => {
  it("is what Daive keeps items of: mine first, a row only when it is no target", () => {
    const named = (name: string, patch: Partial<CatalogSchema>) => schema({ name, ...patch })
    const all = [
      named("forge.project.row", { source: "row" }),
      named("forge.issue.row", { source: "row" }),
      named("forge.issue", { source: "target" }),
      named("forge.given", {}),
      named("schemas.contact", { mine: true }),
      named("schemas.letter", { mine: true, type: { choice: ["a"] } }),
    ]
    expect(relatableSchemas(all).map((one) => one.name)).toEqual([
      "schemas.contact",
      "forge.given",
      "forge.issue",
      "forge.project.row",
    ])
  })
})
