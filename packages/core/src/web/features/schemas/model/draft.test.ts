import { SCHEMA_NAME } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  draftOfNew,
  draftOfSaved,
  duplicateOf,
  isDirty,
  nameOf,
  setLabel,
  setName,
  setSchema,
} from "./draft.ts"

describe("the draft of a schema", () => {
  it("names it from its label", () => {
    assert.strictEqual(nameOf("Review finding"), "review_finding")
    assert.strictEqual(nameOf("2 Événements liés!"), "evenements_lies")
    assert.strictEqual(nameOf("123"), "")
    assert.isTrue(nameOf(`${"a".repeat(39)} b`).length <= 40)
    assert.match(nameOf(`${"a".repeat(39)} b`), SCHEMA_NAME)
  })

  it("lets the name follow the label until one is typed, and again once emptied", () => {
    const labelled = setLabel(draftOfNew(), "A finding")
    assert.strictEqual(labelled.document.name, "a_finding")
    const named = setName(labelled, "My-own name")
    assert.strictEqual(named.document.name, "my_own_name")
    assert.strictEqual(setLabel(named, "Other").document.name, "my_own_name")
    assert.strictEqual(setLabel(setName(named, ""), "Other").document.name, "other")
  })

  it("never renames a saved schema with its label", () => {
    const saved = draftOfSaved(
      {
        version: 1,
        name: "finding",
        label: "Finding",
        description: "",
        schema: { list: "string" },
      },
      "finding",
      "d1",
    )
    const next = setLabel(saved, "Problem")
    assert.strictEqual(next.document.name, "finding")
    assert.isTrue(isDirty(next))
    assert.isFalse(isDirty(setLabel(next, "Finding")))
  })

  it("sees a change of the order of the fields", () => {
    const draft = draftOfNew({
      version: 1,
      name: "a",
      label: "A",
      description: "",
      schema: { record: { x: "string", y: "integer" } },
    })
    assert.isTrue(isDirty(setSchema(draft, { record: { y: "integer", x: "string" } })))
    assert.isFalse(isDirty(setSchema(draft, { record: { x: "string", y: "integer" } })))
  })

  it("duplicates under a free name, as a type of its own", () => {
    const copy = duplicateOf(
      { name: "gitlab.x", description: "d", type: { record: { a: "string" }, named: "gitlab.x" } },
      "Finding",
      new Set(["finding", "finding_2"]),
    )
    assert.strictEqual(copy.name, "finding_3")
    assert.deepStrictEqual(copy.schema, { record: { a: "string" } })
  })
})
