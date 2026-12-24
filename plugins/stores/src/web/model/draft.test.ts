import { assert, describe, it } from "@effect/vitest"
import { blankDraft, changesOf, pluralOf, sampleItem } from "./draft.ts"

const TYPE = {
  record: { name: "string", active: "boolean", wants: "boolean" },
  required: ["name", "active"],
} as const

describe("what I type of an item", () => {
  it("sends what changed alone, emptied fields included", () => {
    assert.deepStrictEqual(
      changesOf(
        { name: "Ada", tags: ["a"], age: 3 },
        { name: "Ada", tags: ["a", "b"], age: undefined },
      ),
      { tags: ["a", "b"], age: null },
    )
    assert.deepStrictEqual(changesOf({}, { name: undefined }), {})
  })

  it("starts a yes or no that must be said as no, and leaves the others unsaid", () => {
    assert.deepStrictEqual(blankDraft(TYPE), { active: false })
    assert.hasAllKeys(sampleItem(TYPE, 0).values, ["name", "active", "wants"])
  })

  it("offers a title in the plural", () => {
    assert.deepStrictEqual(["Company", "Key", "Box", "Book"].map(pluralOf), [
      "Companies",
      "Keys",
      "Boxes",
      "Books",
    ])
  })
})
