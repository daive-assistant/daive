import { describe, expect, it } from "vitest"
import { type FieldType, TEXT_TYPES, valueIssues } from "../contracts/index.ts"
import { sampleValueOf } from "./sampleValue.ts"

describe("the sample of a type", () => {
  it("is a value of it, whatever its depth", () => {
    const flat = [...TEXT_TYPES, "number", "integer", "boolean", "date", "datetime"] as const
    const type: FieldType = {
      list: {
        record: {
          ...Object.fromEntries(flat.map((one) => [one, one])),
          size: { choice: ["small", "large"] },
          on: { target: "gitlab.merge_request" },
          any: { target: "*" },
          deep: { list: { record: { tags: { list: "string" } }, required: ["tags"] } },
        },
        required: [...flat, "size", "on", "any", "deep"],
      },
    }
    const sample = sampleValueOf(type)
    expect(valueIssues(type, sample)).toEqual([])
    expect(sample).toHaveLength(1)
  })
})
