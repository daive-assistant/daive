import { assert, describe, it } from "@effect/vitest"
import {
  exampleOf,
  jsonIn,
  schemaProblems,
  valueProblems,
} from "../src/server/domain/jsonSchema.ts"

const SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string", minLength: 2 },
    age: { type: "integer", minimum: 0 },
    tags: { type: "array", items: { type: "string" }, maxItems: 2 },
    kind: { enum: ["a", "b"] },
    pet: { $ref: "#/$defs/pet" },
  },
  required: ["name"],
  additionalProperties: false,
  $defs: { pet: { type: "object", properties: { legs: { type: "number" } }, required: ["legs"] } },
}

describe("checking a JSON value against a schema", () => {
  it("accepts a value that fits", () => {
    assert.deepStrictEqual(
      valueProblems(SCHEMA, { name: "Al", age: 3, tags: ["x"], kind: "a", pet: { legs: 4 } }),
      [],
    )
  })

  it("says each problem with where it is", () => {
    assert.deepStrictEqual(
      valueProblems(SCHEMA, {
        name: "A",
        age: 1.5,
        tags: ["x", "y", "z"],
        kind: "c",
        pet: {},
        extra: 1,
      }),
      [
        "name must have at least 2 characters",
        "age must be integer, not number",
        "tags must have at most 2 items",
        'kind must be one of "a", "b"',
        "pet lacks the property legs",
        "the answer has the property extra, which is not allowed",
      ],
    )
  })

  it("says a missing required property and a wrong root type", () => {
    assert.deepStrictEqual(valueProblems(SCHEMA, {}), ["the answer lacks the property name"])
    assert.deepStrictEqual(valueProblems(SCHEMA, []), ["the answer must be object, not array"])
  })

  it("follows anyOf, oneOf and tuple items", () => {
    const schema = { anyOf: [{ type: "string" }, { type: "null" }] }
    assert.deepStrictEqual(valueProblems(schema, null), [])
    assert.deepStrictEqual(valueProblems(schema, 3), ["the answer fits none of the allowed shapes"])
    assert.deepStrictEqual(
      valueProblems({ items: [{ type: "string" }, { type: "number" }] }, ["a", "b"]),
      ["[1] must be number, not string"],
    )
  })

  it("flags a $ref it cannot follow, in the schema", () => {
    assert.deepStrictEqual(schemaProblems(SCHEMA), [])
    assert.lengthOf(schemaProblems({ properties: { a: { $ref: "http://example.com/x" } } }), 1)
    assert.lengthOf(schemaProblems("nope"), 1)
  })
})

describe("the JSON in a model's answer", () => {
  it("reads bare JSON, a fenced block and the first object in prose", () => {
    assert.deepStrictEqual(jsonIn('{"a": 1}'), { a: 1 })
    assert.deepStrictEqual(jsonIn('Here:\n```json\n{"a": [1, 2]}\n```'), { a: [1, 2] })
    assert.deepStrictEqual(jsonIn('echo: {"a": "}"} and more'), { a: "}" })
    assert.isUndefined(jsonIn("no json at all"))
  })
})

describe("a plausible value for a schema", () => {
  it("fits the schema it was made from", () => {
    const value = exampleOf(SCHEMA)
    assert.deepStrictEqual(valueProblems(SCHEMA, value), [])
  })
})
