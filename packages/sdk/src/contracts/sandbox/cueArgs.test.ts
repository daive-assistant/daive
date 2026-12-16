import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { cueArgsOf } from "./cueArgs.ts"

describe("cueArgsOf", () => {
  it("describes each property of an object: its kind, whether it is required, its choices", () => {
    const args = cueArgsOf(
      Schema.Struct({
        key: Schema.optional(Schema.String),
        url: Schema.String.annotate({ description: "Where it points" }),
        count: Schema.Number,
        times: Schema.Int,
        loud: Schema.optionalKey(Schema.Boolean),
        state: Schema.Literals(["open", "closed"]),
        status: Schema.optional(Schema.Literals([500, 401])),
        tags: Schema.Array(Schema.String),
      }),
    )
    assert.deepStrictEqual(args, [
      { name: "key", required: false, kind: "string" },
      { name: "url", required: true, kind: "string", description: "Where it points" },
      { name: "count", required: true, kind: "number" },
      { name: "times", required: true, kind: "integer" },
      { name: "loud", required: false, kind: "boolean" },
      { name: "state", required: true, kind: "choice", choices: ["open", "closed"] },
      { name: "status", required: false, kind: "choice", choices: [500, 401] },
      { name: "tags", required: true, kind: "json" },
    ])
  })

  it("leaves what is not an object of properties to JSON", () => {
    assert.isNull(cueArgsOf(Schema.String))
    assert.isNull(cueArgsOf(Schema.Array(Schema.Number)))
  })
})
