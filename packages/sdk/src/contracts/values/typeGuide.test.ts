import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { FieldType } from "./FieldType.ts"
import { TYPE_GUIDE } from "./typeGuide.ts"

describe("the guide of the types", () => {
  it("gives types that Daive reads", () => {
    const words = TYPE_GUIDE.match(/Short: (.*?), \{/)?.[1]?.match(/"[a-z]+"/g) ?? []
    assert.isAtLeast(words.length, 9)
    for (const word of words) {
      assert.strictEqual(Schema.decodeUnknownSync(FieldType)(JSON.parse(word)), JSON.parse(word))
    }
    const schema = TYPE_GUIDE.match(/\{ "type": "object", "properties".*?"required": \["file"\] \}/)
    assert.deepStrictEqual(Schema.decodeUnknownSync(FieldType)(JSON.parse(schema?.[0] ?? "")), {
      record: { file: "path", lines: { list: "integer" } },
      required: ["file"],
      about: { file: { description: "Where it is" } },
    })
  })
})
