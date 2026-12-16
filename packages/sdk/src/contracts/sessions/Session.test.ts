import { assert, describe, it } from "@effect/vitest"
import { literal } from "../values/Text.ts"
import { resultJsonSchemaOf } from "./Session.ts"

describe("resultJsonSchemaOf", () => {
  it("asks for the verdict", () => {
    assert.deepStrictEqual(resultJsonSchemaOf({ verdict: true, outputs: [] }), {
      type: "object",
      properties: {
        verdict: {
          type: "string",
          enum: ["ok", "blocked", "failed"],
          description: "ok: done; blocked: needs the person; failed: could not do it.",
        },
        summary: {
          type: "string",
          maxLength: 1000,
          description: "What was done, in one or two sentences.",
        },
        url: {
          anyOf: [{ type: "string", format: "uri", maxLength: 2000 }, { type: "null" }],
          description: "The http(s) link of what was produced, or null.",
        },
      },
      required: ["verdict", "summary", "url"],
      additionalProperties: false,
    })
  })

  it("puts custom outputs under data, the optional ones nullable", () => {
    const schema = resultJsonSchemaOf({
      verdict: false,
      outputs: [
        {
          name: "risk",
          type: { choice: ["low", "high"] },
          label: literal("Risk"),
          description: "How risky.",
        },
        {
          name: "files",
          type: { list: "path" },
          label: literal("Files"),
          description: "Files touched.",
          required: false,
        },
      ],
    })
    assert.deepStrictEqual(schema, {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            risk: { type: "string", enum: ["low", "high"], description: "How risky." },
            files: {
              anyOf: [{ type: "array", items: { type: "string" } }, { type: "null" }],
              description: "Files touched.",
            },
          },
          required: ["risk"],
          additionalProperties: false,
        },
      },
      required: ["data"],
      additionalProperties: false,
    })
  })

  it("describes targets as references", () => {
    const schema = resultJsonSchemaOf({
      verdict: false,
      outputs: [
        {
          name: "mr",
          type: { target: "forge.merge_request" },
          label: literal("MR"),
          description: "The merge request opened.",
        },
      ],
    }) as { properties: { data: { properties: { mr: { type: string } } } } }
    assert.strictEqual(schema.properties.data.properties.mr.type, "string")
  })

  it("does not require data beside a verdict: a blocked answer has none to give", () => {
    const schema = resultJsonSchemaOf({
      verdict: true,
      outputs: [
        { name: "text", type: "markdown", label: literal("Text"), description: "The report." },
      ],
    }) as {
      required: ReadonlyArray<string>
      properties: { data: { required: ReadonlyArray<string> } }
    }
    assert.deepStrictEqual(schema.required, ["verdict", "summary", "url"])
    assert.deepStrictEqual(schema.properties.data.required, ["text"])
  })
})
