import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { FieldType } from "../values/FieldType.ts"
import { literal } from "../values/Text.ts"
import { typeOfSchema } from "../values/typeSchema.ts"
import { valueIssues } from "../values/Value.ts"
import type { CatalogSnapshot } from "./CatalogRpcs.ts"
import type { NamedSchema } from "./NamedSchema.ts"
import { copyOf, copyStateOf, detached, namedSchemasOf, schemaUsesOf } from "./namedSchemas.ts"

const FINDING: NamedSchema = {
  name: "schemas.finding",
  plugin: "schemas",
  label: literal("Finding"),
  description: "",
  type: { record: { file: "path", line: "integer" }, required: ["file"] },
  mine: true,
}

const catalog = (more: Partial<CatalogSnapshot> = {}): CatalogSnapshot => ({
  targetKinds: [],
  actionKinds: [],
  operations: [],
  functions: [],
  stores: [],
  schemas: [FINDING],
  variables: [],
  tools: [],
  launchables: [],
  unlisted: [],
  ...more,
})

const action = (type: FieldType): CatalogSnapshot["launchables"][number] => ({
  subject: { kind: "agent", name: "review" },
  digest: "d",
  label: literal("Review"),
  description: literal(""),
  inputs: [],
  outputs: [{ name: "findings", type, label: literal("Findings"), description: "" }],
  bindings: [],
  placement: { _tag: "Here" },
  effects: "read",
  issues: [],
  editor: "/p/agents/a/review",
})

describe("a copy of a schema", () => {
  it("is written whole with its schema's name, and reads back", () => {
    const copy = copyOf(FINDING)
    const written = Schema.encodeSync(FieldType)(copy)
    assert.deepStrictEqual(written, {
      type: "object",
      properties: { file: { type: "string", format: "path" }, line: { type: "integer" } },
      required: ["file"],
      "x-daive-schema": "schemas.finding",
    })
    assert.deepStrictEqual(Schema.decodeUnknownSync(FieldType)(written), copy)
    const choice: FieldType = { choice: ["a", "b"], named: "schemas.ab" }
    assert.deepStrictEqual(
      Schema.decodeUnknownSync(FieldType)(Schema.encodeSync(FieldType)(choice)),
      choice,
    )
  })

  it("checks values as its schema does", () => {
    assert.strictEqual(valueIssues(copyOf(FINDING), { line: 2 })[0]?.at, "file")
    assert.deepStrictEqual(valueIssues(copyOf(FINDING), { file: "a.ts" }), [])
  })

  it("leaves a type of its own in the notation it had", () => {
    assert.deepStrictEqual(
      Schema.encodeSync(FieldType)(detached(copyOf({ name: "x", type: { choice: ["a"] } }))),
      {
        choice: ["a"],
      },
    )
  })

  it("refuses the word on a type that has no name", () => {
    const read = typeOfSchema({ type: "string", "x-daive-schema": "schemas.finding" })
    assert.strictEqual(read._tag === "Problems" ? read.problems[0].at : null, "x-daive-schema")
  })

  it("says whether it is behind", () => {
    const copy = copyOf(FINDING)
    assert.strictEqual(copyStateOf(copy, [FINDING]), "same")
    assert.strictEqual(copyStateOf(copy, [{ ...FINDING, type: { record: {} } }]), "behind")
    assert.strictEqual(copyStateOf(copy, []), "gone")
    assert.strictEqual(copyStateOf(detached(copy), [FINDING]), null)
  })
})

describe("the schemas of a catalog", () => {
  it("reads those its functions and stores already say, and no plain type", () => {
    const fn: CatalogSnapshot["functions"][number] = {
      id: "forge.list",
      plugin: "forge",
      kind: "forge.issue",
      label: literal("List"),
      description: "",
      inputs: [{ name: "state", type: { choice: ["open"] }, label: literal("State") }],
      outputs: [
        { name: "names", type: { list: "string" }, label: literal("Names"), description: "" },
        {
          name: "items",
          type: { list: { record: { id: "number" } } },
          label: literal("Items"),
          description: "",
        },
      ],
      effect: "read",
      confirm: false,
      trust: "team",
    }
    const stores: CatalogSnapshot["stores"] = [
      {
        plugin: "forge",
        kinds: [
          {
            kind: "forge.issue",
            id: "string",
            fields: { by: { ref: "forge.user" }, labels: "string[]" },
          },
          { kind: "forge.user", id: "number", fields: {} },
        ],
        sources: [],
      },
    ]
    const found = namedSchemasOf(catalog({ functions: [fn], operations: [fn], stores }))
    assert.deepStrictEqual(
      found.map((one) => [one.name, one.source]),
      [
        ["schemas.finding", "registered"],
        ["forge.list.items", "function"],
        ["forge.list.input.state", "function"],
        ["forge.issue.row", "row"],
        ["forge.user.row", "row"],
      ],
    )
    assert.deepStrictEqual(found[3]?.type, {
      record: { id: "string", by: "number", labels: { list: "string" } },
      required: ["id"],
    })
  })

  it("tells where a schema is used, however deep, and which copies are behind", () => {
    const report: NamedSchema = {
      ...FINDING,
      name: "schemas.report",
      type: {
        record: { worst: { record: {}, named: "schemas.finding" } },
      },
    }
    const uses = schemaUsesOf(
      catalog({
        schemas: [FINDING, report],
        launchables: [action({ list: copyOf(FINDING) })],
        variables: [
          {
            name: "known",
            description: "",
            type: { list: copyOf(FINDING) },
            value: [],
            approved: true,
            digest: "d",
          },
        ],
      }),
    ).get("schemas.finding")
    assert.deepStrictEqual(
      uses?.map((one) => [one.key, one.side, one.at, one.state]),
      [
        ["agent:review", "output", "findings[]", "same"],
        ["schema:schemas.report", "field", "worst", "behind"],
        ["variable:known", "field", "[]", "same"],
      ],
    )
  })
})
