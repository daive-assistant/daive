import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { FieldType, type ListType, type RecordType } from "../values/FieldType.ts"
import { literal } from "../values/Text.ts"
import { typeOfSchema } from "../values/typeSchema.ts"
import { valueIssues } from "../values/Value.ts"
import type { CatalogSnapshot } from "./CatalogRpcs.ts"
import type { NamedSchema } from "./NamedSchema.ts"
import {
  changesSeen,
  checkedType,
  detached,
  followSchemas,
  linkStateOf,
  movedIn,
  namedSchemasOf,
  referenceTo,
  schemaUsesOf,
  unfitUsesOf,
} from "./namedSchemas.ts"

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

describe("a reference to a schema", () => {
  it("is written whole with its schema's name, and reads back", () => {
    const held = referenceTo(FINDING)
    const written = Schema.encodeSync(FieldType)(held)
    assert.deepStrictEqual(written, {
      type: "object",
      properties: { file: { type: "string", format: "path" }, line: { type: "integer" } },
      required: ["file"],
      "x-daive-schema": "schemas.finding",
    })
    assert.deepStrictEqual(Schema.decodeUnknownSync(FieldType)(written), held)
    const choice: FieldType = { choice: ["a", "b"], named: "schemas.ab" }
    assert.deepStrictEqual(
      Schema.decodeUnknownSync(FieldType)(Schema.encodeSync(FieldType)(choice)),
      choice,
    )
  })

  it("checks values as its schema does", () => {
    assert.strictEqual(valueIssues(referenceTo(FINDING), { line: 2 })[0]?.at, "file")
    assert.deepStrictEqual(valueIssues(referenceTo(FINDING), { file: "a.ts" }), [])
  })

  it("leaves a type of its own in the notation it had", () => {
    assert.deepStrictEqual(
      Schema.encodeSync(FieldType)(detached(referenceTo({ name: "x", type: { choice: ["a"] } }))),
      {
        choice: ["a"],
      },
    )
  })

  it("refuses the word on a type that has no name", () => {
    const read = typeOfSchema({ type: "string", "x-daive-schema": "schemas.finding" })
    assert.strictEqual(read._tag === "Problems" ? read.problems[0].at : null, "x-daive-schema")
  })

  const { record } = FINDING.type as RecordType
  const now = (type: FieldType): NamedSchema => ({ ...FINDING, type })
  const wider = now({ record: { ...record, note: "text" }, required: ["file", "note"] })

  it("follows its schema, and keeps what it was checked against until I say it is right", () => {
    const held = referenceTo(FINDING)
    assert.deepStrictEqual(followSchemas(held, [FINDING]), held)
    const moved = followSchemas({ list: held }, [wider]) as ListType
    assert.deepStrictEqual(moved.list, {
      ...(wider.type as RecordType),
      named: "schemas.finding",
      seen: FINDING.type,
    })
    assert.deepStrictEqual(
      changesSeen(moved.list).map((one) => [one._tag, one.at]),
      [["Added", "note"]],
    )
    assert.lengthOf(movedIn([moved]), 1)
    // Written and read again, and followed again: the same. What it takes is what the schema says.
    const again = Schema.decodeUnknownSync(FieldType)(Schema.encodeSync(FieldType)(moved))
    assert.deepStrictEqual(again, moved)
    assert.deepStrictEqual(followSchemas(again, [wider]), moved)
    assert.strictEqual(valueIssues(moved, [{ file: "a.ts" }])[0]?.at, "0.note")
    assert.deepStrictEqual(checkedType(moved.list), referenceTo(wider))
    // The schema is as it was again: nothing to check.
    assert.deepStrictEqual(followSchemas(moved, [FINDING]), { list: held })
    assert.deepStrictEqual(movedIn([{ list: held }]), [])
  })

  it("follows words alone without asking me to check them", () => {
    const words = now({ ...(FINDING.type as RecordType), about: { file: { label: "File" } } })
    assert.deepStrictEqual(followSchemas(referenceTo(FINDING), [words]), referenceTo(words))
  })

  it("follows a schema held by another one", () => {
    const report: NamedSchema = {
      ...FINDING,
      name: "schemas.report",
      type: { record: { worst: referenceTo(FINDING) } },
    }
    const moved = followSchemas(referenceTo(report), [report, wider])
    assert.deepStrictEqual(
      changesSeen(moved).map((one) => one.at),
      ["worst.note"],
    )
  })

  it("keeps its shape when the schema is gone, holds itself or grew past the limits", () => {
    const held = referenceTo(FINDING)
    assert.deepStrictEqual(followSchemas(held, []), held)
    assert.strictEqual(linkStateOf(held, []), "gone")
    const large = now({
      record: Object.fromEntries(Array.from({ length: 201 }, (_, at) => [`f${at}`, "string"])),
    })
    assert.deepStrictEqual(followSchemas(held, [large]), held)
    assert.strictEqual(linkStateOf(held, [large]), "behind")
    const itself = now({ record: { ...record, next: held } })
    const once = followSchemas(held, [itself]) as RecordType
    assert.deepStrictEqual(Object.keys(once.record), ["file", "line", "next"])
    assert.strictEqual(linkStateOf(held, [FINDING]), "follows")
    assert.strictEqual(linkStateOf(detached(held), [FINDING]), null)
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

  it("tells where a schema is used, however deep, and what no longer fits it", () => {
    const { record } = FINDING.type as RecordType
    const report: NamedSchema = {
      ...FINDING,
      name: "schemas.report",
      type: { record: { worst: referenceTo(FINDING) } },
    }
    const usesWith = (type: FieldType) => {
      const schemas = [{ ...FINDING, type }, report]
      const held = followSchemas({ list: referenceTo(FINDING) }, schemas)
      const both = {
        ...action(held),
        inputs: [{ name: "all", type: held, label: literal("All") }],
      }
      const known = {
        name: "known",
        description: "",
        type: held,
        value: [],
        approved: true,
        digest: "d",
      }
      return schemaUsesOf(catalog({ schemas, launchables: [both], variables: [known] }))
    }
    const standing = (type: FieldType) =>
      usesWith(type)
        .get("schemas.finding")
        ?.map((one) => [one.key, one.side, one.at, one.state, one.fits])
    const all = (input: boolean, output: boolean) => [
      ["agent:review", "input", "all[]", "follows", input],
      ["agent:review", "output", "findings[]", "follows", output],
      ["schema:schemas.report", "field", "worst", "follows", true],
      ["variable:known", "field", "[]", "follows", true],
    ]
    assert.deepStrictEqual(standing(FINDING.type), all(true, true))
    // One more field it may leave out: nothing to fix.
    assert.deepStrictEqual(
      standing({ record: { ...record, note: "text" }, required: ["file"] }),
      all(true, true),
    )
    // One it must have: what gives findings lacks it.
    const must: FieldType = { record: { ...record, note: "text" }, required: ["file", "note"] }
    assert.deepStrictEqual(standing(must), all(true, false))
    assert.deepStrictEqual(
      [...unfitUsesOf(usesWith(must))].map(([key, uses]) => [key, uses.map((one) => one.at)]),
      [["agent:review", ["findings[]"]]],
    )
    // The file is gone: what reads findings needs it.
    assert.deepStrictEqual(standing({ record: { line: "integer" } }), all(false, true))
  })
})
