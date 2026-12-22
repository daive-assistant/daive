import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { assignable, FieldType, type RecordType } from "./FieldType.ts"

describe("assignable", () => {
  it("fills the same type", () => {
    assert.isTrue(assignable("number", "number"))
    assert.isTrue(assignable("date", "date"))
    assert.isFalse(assignable("number", "boolean"))
  })

  it("lets text types fill any text type, checked at plan time", () => {
    assert.isTrue(assignable("string", "url"))
    assert.isTrue(assignable("markdown", "text"))
    assert.isFalse(assignable("number", "string"))
    assert.isFalse(assignable("string", "number"))
  })

  it("fills a choice with a subset, and a text type", () => {
    assert.isTrue(assignable({ choice: ["a"] }, { choice: ["a", "b"] }))
    assert.isFalse(assignable({ choice: ["a", "c"] }, { choice: ["a", "b"] }))
    assert.isTrue(assignable({ choice: ["a"] }, "string"))
    assert.isFalse(assignable("string", { choice: ["a"] }))
  })

  it("fills a target of its kind, any target, and a text type with its label", () => {
    assert.isTrue(assignable({ target: "forge.merge_request" }, { target: "forge.merge_request" }))
    assert.isTrue(assignable({ target: "forge.merge_request" }, { target: "*" }))
    assert.isFalse(assignable({ target: "forge.merge_request" }, { target: "tickets.issue" }))
    assert.isFalse(assignable({ target: "*" }, { target: "tickets.issue" }))
    assert.isTrue(assignable({ target: "tickets.issue" }, "markdown"))
  })

  it("fills a list with a list of what fills its items, never a scalar", () => {
    assert.isTrue(assignable({ list: "string" }, { list: "text" }))
    assert.isTrue(assignable({ list: { target: "x.y" } }, { list: { target: "*" } }))
    assert.isFalse(assignable("string", { list: "string" }))
    assert.isFalse(assignable({ list: "string" }, "string"))
    assert.isFalse(assignable({ list: "number" }, { list: "string" }))
  })

  const finding: RecordType = {
    record: { id: "string", file: "path", line: "number", tags: { list: "string" } },
    required: ["id", "file"],
  }

  it("fills a record with a record of the same fields or more", () => {
    assert.isTrue(assignable(finding, finding))
    assert.isTrue(
      assignable(
        { record: { ...finding.record, url: "url" }, required: ["id", "file", "url"] },
        finding,
      ),
    )
    // A field the target requires is missing; an optional one may be left out.
    assert.isFalse(assignable({ record: { id: "string" } }, finding))
    assert.isTrue(assignable({ record: { id: "string", file: "path" } }, finding))
    // Each field is filled as a field of its own.
    assert.isTrue(assignable({ record: { id: "string", file: "string" } }, finding))
    assert.isFalse(assignable({ record: { id: "string", file: "number" } }, finding))
    assert.isFalse(assignable({ record: { id: "string", file: "path", tags: "string" } }, finding))
  })

  it("never mixes records with scalars or lists", () => {
    assert.isFalse(assignable(finding, "text"))
    assert.isFalse(assignable("text", finding))
    assert.isFalse(assignable({ list: finding }, finding))
    assert.isTrue(assignable({ list: finding }, { list: finding }))
    assert.isFalse(assignable({ list: "string" }, { list: finding }))
  })

  it("decodes records one level deep only", () => {
    const decode = Schema.decodeUnknownExit(FieldType)
    assert.isTrue(decode(finding)._tag === "Success")
    assert.isTrue(decode({ list: finding })._tag === "Success")
    assert.isTrue(decode({ record: { inner: finding } })._tag === "Failure")
    assert.isTrue(decode({ record: { inner: { list: finding } } })._tag === "Failure")
    assert.isTrue(decode({ list: { list: "string" } })._tag === "Failure")
  })
})

describe("a type as it is written", () => {
  const read = Schema.decodeUnknownSync(FieldType)
  const write = Schema.encodeSync(FieldType)
  const readable = (json: unknown) => Schema.decodeUnknownResult(FieldType)(json)._tag === "Success"

  it("keeps the short notation of before, unchanged", () => {
    const types: ReadonlyArray<FieldType> = [
      "string",
      "file",
      { choice: ["a", "b"] },
      { target: "*" },
      { list: "markdown" },
      { list: { record: { file: "path", tags: { list: "string" } }, required: ["file"] } },
      { record: { count: "number" } },
    ]
    for (const type of types) {
      assert.deepStrictEqual(read(type), type)
      assert.deepStrictEqual<unknown>(write(read(type)), type)
    }
  })

  it("writes a JSON Schema for what the short notation cannot say", () => {
    const people: FieldType = {
      list: { record: { name: "string", born: "date", address: { record: { city: "string" } } } },
    }
    const schema = {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          born: { type: "string", format: "date" },
          address: { type: "object", properties: { city: { type: "string" } } },
        },
      },
    }
    assert.deepStrictEqual(write(people), schema)
    assert.deepStrictEqual(read(schema), people)
    assert.deepStrictEqual(write("integer"), { type: "integer" })
  })

  it("reads a JSON Schema the short notation could say, and writes it short", () => {
    assert.strictEqual(write(read({ type: "string", format: "uri" })), "url")
  })

  it("does not widen the short notation", () => {
    assert.isFalse(readable("integer"))
    assert.isFalse(readable({ list: { list: "string" } }))
    assert.isFalse(readable({ record: { a: { record: {} } } }))
    assert.isFalse(readable("word"))
  })

  it("says in words where a schema stops being one Daive reads", () => {
    const found = Schema.decodeUnknownResult(FieldType)({
      type: "array",
      items: { type: "string", minLength: 2 },
    })
    if (found._tag !== "Failure") return assert.fail("read")
    assert.include(found.failure.message, "Daive does not read “minLength”")
    assert.include(found.failure.message, '["items"]["minLength"]')
  })

  it("is completed by an editor", () => {
    const { schema } = Schema.toJsonSchemaDocument(Schema.Struct({ type: FieldType }))
    assert.include(JSON.stringify(schema), "http://json-schema.org/draft-07/schema#")
    assert.include(JSON.stringify(schema), '"markdown"')
  })
})

describe("assignable, deeper", () => {
  it("fills what is in a list or a record at any depth", () => {
    assert.isTrue(assignable({ list: { list: "integer" } }, { list: { list: "number" } }))
    assert.isFalse(assignable("number", "integer"))
    assert.isTrue(assignable("datetime", "date"))
    assert.isFalse(assignable("date", "datetime"))
    const deep = (type: FieldType): FieldType => ({ record: { a: { record: { b: type } } } })
    assert.isTrue(assignable(deep("url"), deep("string")))
    assert.isFalse(assignable(deep("number"), deep("string")))
  })
})
