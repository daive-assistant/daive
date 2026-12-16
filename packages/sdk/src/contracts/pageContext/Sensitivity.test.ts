import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { PageContext } from "./PageContext.ts"
import { classified, sensitivityOf } from "./Sensitivity.ts"

describe("classified", () => {
  it("puts the class on the schema, and sensitivityOf reads it back", () => {
    const Title = Schema.String.pipe(classified("written"))
    assert.strictEqual(sensitivityOf(Title), "written")
    assert.strictEqual(sensitivityOf(Schema.String), undefined)
  })

  it("keeps the schema's behaviour", () => {
    const Count = Schema.Number.pipe(classified("technical"))
    assert.strictEqual(Schema.decodeUnknownSync(Count)(3), 3)
  })

  it("classifies a struct's fields one by one", () => {
    const { path, route, title } = PageContext.fields
    assert.deepStrictEqual(
      [sensitivityOf(path), sensitivityOf(route), sensitivityOf(title)],
      ["reference", "technical", "written"],
    )
  })
})
