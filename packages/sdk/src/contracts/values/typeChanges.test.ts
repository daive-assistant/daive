import { assert, describe, it } from "@effect/vitest"
import type { FieldType } from "./FieldType.ts"
import { typeChanges } from "./typeChanges.ts"

/** Each change in short: its place, what it is, and whom it breaks. */
const short = (before: FieldType, after: FieldType) =>
  typeChanges(before, after).map(({ at, _tag, breaks }) => [
    at,
    _tag,
    [...(breaks.reads ? ["reads"] : []), ...(breaks.gives ? ["gives"] : [])].join(" "),
  ])

describe("what changed in a type", () => {
  it("tells the fields that came, went and changed, at their place", () => {
    assert.deepStrictEqual(
      short(
        {
          record: {
            title: "string",
            note: "text",
            count: "integer",
            lines: { list: { record: { price: "number", tax: "number" }, required: ["price"] } },
          },
          required: ["title", "count"],
        },
        {
          record: {
            count: "number",
            lines: { list: { record: { price: "string", tax: "number" }, required: ["tax"] } },
            owner: "string",
            team: "string",
          },
          required: ["count", "owner"],
        },
      ),
      [
        ["title", "Removed", "reads"],
        ["note", "Removed", "reads"],
        ["count", "Type", "reads"],
        ["lines[].price", "Required", "reads"],
        ["lines[].price", "Type", "reads gives"],
        ["lines[].tax", "Required", "gives"],
        ["owner", "Added", "gives"],
        ["team", "Added", ""],
      ],
    )
  })

  it("tells the values of a choice, and a type that is of another shape", () => {
    assert.deepStrictEqual(typeChanges({ choice: ["a", "b"] }, { choice: ["b", "c"] }), [
      {
        _tag: "Values",
        at: "",
        added: ["c"],
        removed: ["a"],
        breaks: { reads: true, gives: true },
      },
    ])
    assert.deepStrictEqual(short({ choice: ["a", "b"] }, { choice: ["b", "a"] }), [])
    assert.deepStrictEqual(short({ list: "string" }, "string"), [["", "Type", "reads gives"]])
    assert.deepStrictEqual(short({ target: "forge.issue" }, { target: "*" }), [
      ["", "Type", "reads"],
    ])
  })

  it("tells nothing when only words changed, or the schema a part refers to", () => {
    assert.deepStrictEqual(
      short(
        { record: { by: { record: { id: "string" }, named: "schemas.user" } } },
        {
          record: { by: { record: { id: "string" }, about: { id: { description: "Theirs" } } } },
          about: { by: { label: "Author" } },
        },
      ),
      [],
    )
  })
})
