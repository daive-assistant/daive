import { assert, describe, it } from "@effect/vitest"
import type { Section } from "../../shared/store.ts"
import { place, removeSection, retitle, shiftSection, takeOut, widen } from "./arrange.ts"

const SECTIONS: ReadonlyArray<Section> = [
  { title: "Who", fields: [{ field: "name" }, { field: "email", width: "half" }] },
  { fields: [{ field: "notes" }] },
]
const names = (sections: ReadonlyArray<Section>) =>
  sections.map((one) => one.fields.map(({ field }) => field).join(" "))

describe("arranging sections", () => {
  it("moves a field within its section, to another, and out", () => {
    assert.deepStrictEqual(names(place(SECTIONS, { field: "email" }, 0, 0)), [
      "email name",
      "notes",
    ])
    assert.deepStrictEqual(names(place(SECTIONS, { field: "name" }, 1)), ["email", "notes name"])
    assert.deepStrictEqual(names(takeOut(SECTIONS, "notes")), ["name email", ""])
  })

  it("keeps in the file only what is said", () => {
    assert.deepStrictEqual(widen(SECTIONS, "email", false)[0]?.fields[1], { field: "email" })
    assert.deepStrictEqual(retitle(SECTIONS, 0, { title: "" })[0], {
      fields: SECTIONS[0]?.fields ?? [],
    })
    assert.deepStrictEqual(retitle(SECTIONS, 1, { aside: true })[1], {
      aside: true,
      fields: [{ field: "notes" }],
    })
  })

  it("orders the sections, within bounds", () => {
    assert.deepStrictEqual(names(shiftSection(SECTIONS, 0, 1)), ["notes", "name email"])
    assert.strictEqual(shiftSection(SECTIONS, 0, -1), SECTIONS)
    assert.deepStrictEqual(names(removeSection(SECTIONS, 0)), ["notes"])
  })
})
