import { Result } from "effect"
import { describe, expect, it } from "vitest"
import type { FieldType } from "../values/FieldType.ts"
import {
  mySchemaName,
  readSchemaFile,
  type SchemaDocument,
  schemaFileText,
  schemaIssues,
} from "./SchemaDocument.ts"

const of = (schema: FieldType, patch: Partial<SchemaDocument> = {}): SchemaDocument => ({
  version: 1,
  name: "finding",
  label: "Finding",
  description: "",
  schema,
  ...patch,
})
const codesOf = (document: SchemaDocument) =>
  schemaIssues(document).map((one) => [one.at, one.code.replace("core.schemas.issue.", "")])

describe("the file of a schema", () => {
  it("holds a JSON Schema, even for a type the short notation says", () => {
    const text = schemaFileText(of({ list: "string" }))
    expect(JSON.parse(text).schema).toEqual({ type: "array", items: { type: "string" } })
  })

  it("gives back what was written, copies of other schemas with their names", () => {
    const document = of({
      record: { items: { list: { choice: ["a", "b"], named: mySchemaName("letter") } } },
      required: ["items"],
    })
    expect(readSchemaFile(schemaFileText(document))).toEqual(Result.succeed(document))
  })

  it("says why it does not read", () => {
    const read = readSchemaFile(
      JSON.stringify({ ...of("string"), schema: { type: "string", pattern: "x" } }),
    )
    expect(Result.isFailure(read) && read.failure.message).toContain("pattern")
  })
})

describe("schemaIssues", () => {
  it("accepts an object, a list and a choice", () => {
    for (const type of [
      { record: { a: "string" } },
      { list: "string" },
      { choice: ["a"] },
    ] satisfies ReadonlyArray<FieldType>) {
      expect(codesOf(of(type))).toEqual([])
    }
  })

  it("names each problem at its field", () => {
    expect(codesOf(of("string", { name: "", label: " " }))).toEqual([
      ["name", "nameEmpty"],
      ["label", "labelEmpty"],
      ["schema", "shape"],
    ])
    expect(codesOf(of({ record: {} }, { name: "My schema" }))).toEqual([
      ["name", "nameInvalid"],
      ["schema", "noField"],
    ])
    expect(codesOf(of({ list: "file" }))).toEqual([["schema", "file"]])
  })

  it("refuses a schema that holds a copy of itself, at any depth", () => {
    const itself: FieldType = { choice: ["a"], named: mySchemaName("finding") }
    expect(codesOf(of({ record: { a: { list: { record: { b: itself } } } } }))).toEqual([
      ["schema", "itself"],
    ])
    expect(codesOf(of({ record: { a: { ...itself, named: "schemas.other" } } }))).toEqual([])
    expect(codesOf(of({ ...itself, named: "schemas.other" }))).toEqual([["schema", "copy"]])
  })
})
