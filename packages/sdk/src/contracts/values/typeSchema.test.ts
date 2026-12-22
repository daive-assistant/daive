import { assert, describe, it } from "@effect/vitest"
import { copyIssues } from "../../i18n/index.ts"
import type { FieldModel as FieldType } from "./FieldShape.ts"
import type { Issue } from "./Issue.ts"
import { SchemaMessages } from "./schemaMessages.ts"
import { schemaOfType, TYPE_LIMITS, typeOfSchema } from "./typeSchema.ts"
import type { Value } from "./Value.ts"

const TYPES: ReadonlyArray<readonly [FieldType, Value]> = [
  ["string", { type: "string" }],
  ["text", { type: "string", format: "multiline" }],
  ["markdown", { type: "string", format: "markdown" }],
  ["url", { type: "string", format: "uri" }],
  ["branch", { type: "string", format: "branch" }],
  ["path", { type: "string", format: "path" }],
  ["number", { type: "number" }],
  ["integer", { type: "integer" }],
  ["boolean", { type: "boolean" }],
  ["date", { type: "string", format: "date" }],
  ["datetime", { type: "string", format: "date-time" }],
  ["file", { type: "object", format: "file" }],
  [{ choice: ["a", "b"] }, { type: "string", enum: ["a", "b"] }],
  [{ target: "forge.issue" }, { type: "object", "x-daive-target": "forge.issue" }],
  [
    { list: { list: "date" } },
    { type: "array", items: { type: "array", items: { type: "string", format: "date" } } },
  ],
  [
    {
      record: {
        file: "path",
        author: { record: { name: "string" }, required: ["name"] },
        lines: { list: "integer", item: { label: "Line" } },
      },
      required: ["file"],
      about: { author: { label: "Author", description: "Who wrote it." } },
    },
    {
      type: "object",
      properties: {
        file: { type: "string", format: "path" },
        author: {
          type: "object",
          properties: { name: { type: "string" } },
          required: ["name"],
          title: "Author",
          description: "Who wrote it.",
        },
        lines: { type: "array", items: { type: "integer", title: "Line" } },
      },
      required: ["file"],
    },
  ],
]

const problemsOf = (json: Value): ReadonlyArray<readonly [string, string | undefined]> => {
  const read = typeOfSchema(json)
  return read._tag === "Type"
    ? []
    : read.problems.map((issue: Issue) => [issue.code.replace("core.schema.", ""), issue.at])
}

describe("the JSON Schema of a type", () => {
  it("says every type, and reads it back", () => {
    for (const [type, schema] of TYPES) {
      assert.deepStrictEqual(schemaOfType(type), schema)
      assert.deepStrictEqual(typeOfSchema(schema), { _tag: "Type", type })
    }
  })

  it("reads texts to choose from without their type, and an open object", () => {
    assert.deepStrictEqual(typeOfSchema({ enum: ["a"] }), { _tag: "Type", type: { choice: ["a"] } })
    assert.deepStrictEqual(typeOfSchema({ type: "object", additionalProperties: true }), {
      _tag: "Type",
      type: { record: {} },
    })
  })

  it("tells each thing it does not read, at its place, and drops none", () => {
    assert.deepStrictEqual(
      problemsOf({
        type: "object",
        additionalProperties: false,
        properties: {
          age: { type: "integer", minimum: 0 },
          name: { type: ["string", "null"] },
          tags: { type: "array", items: { type: "string", default: "x", format: "email" } },
          list: { type: "array" },
          pet: { $ref: "#/$defs/pet" },
          size: { type: "string", properties: {} },
          mood: { type: "string", enum: [1] },
          kind: { type: "text" },
          any: true,
        },
        required: ["age", "nobody"],
      }),
      [
        ["closed", "additionalProperties"],
        ["keyword", "properties.age.minimum"],
        ["typeMany", "properties.name.type"],
        ["nestedDefault", "properties.tags.items.default"],
        ["format", "properties.tags.items.format"],
        ["items", "properties.list"],
        ["reference", "properties.pet.$ref"],
        ["typeMissing", "properties.pet"],
        ["keywordElsewhere", "properties.size.properties"],
        ["choices", "properties.mood.enum"],
        ["typeUnknown", "properties.kind.type"],
        ["notSchema", "properties.any"],
        ["requiredUnknown", "required.1"],
      ],
    )
  })

  it("refuses words that a target or a file cannot have", () => {
    assert.deepStrictEqual(
      problemsOf({ type: "object", "x-daive-target": "a.b", properties: {} }),
      [["keyword", "properties"]],
    )
    assert.deepStrictEqual(problemsOf({ type: "object", "x-daive-target": 1 }), [
      ["target", "x-daive-target"],
    ])
  })

  it("stops past its depth and its number of fields", () => {
    let deep: Value = { type: "string" }
    for (let n = 0; n <= TYPE_LIMITS.depth; n++) deep = { type: "array", items: deep }
    assert.strictEqual(problemsOf(deep)[0]?.[0], "tooDeep")
    const wide = {
      type: "object",
      properties: Object.fromEntries(
        Array.from({ length: TYPE_LIMITS.fields + 5 }, (_, n) => [`f${n}`, { type: "string" }]),
      ),
    }
    assert.deepStrictEqual(
      problemsOf(wide).map(([code]) => code),
      ["tooMany"],
    )
  })

  it("speaks as every catalog does", () => {
    assert.deepStrictEqual(copyIssues(SchemaMessages), [])
  })
})
