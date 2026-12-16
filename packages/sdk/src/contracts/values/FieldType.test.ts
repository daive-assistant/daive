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
