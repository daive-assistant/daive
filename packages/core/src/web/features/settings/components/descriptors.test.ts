import { literal, type SettingsField } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { descriptorOf } from "./descriptors.ts"

const FIELDS: ReadonlyArray<SettingsField> = [
  {
    type: "text",
    name: "url",
    label: literal("Instance"),
    format: "url",
    required: true,
    section: literal("Connection"),
  },
  { type: "secret", name: "token", label: literal("Token"), required: true },
  { type: "number", name: "limit", label: literal("Limit"), min: 1, unit: literal("MR") },
]

const fieldAt = (index: number): SettingsField => {
  const field = FIELDS[index]
  if (field === undefined) throw new Error(`No field ${index}`)
  return field
}

describe("a declared field, as the form draws it", () => {
  it("draws each declared field with its kind, its group and its words", () => {
    assert.deepStrictEqual(descriptorOf(fieldAt(0)), {
      name: "url",
      label: literal("Instance"),
      required: true,
      group: literal("Connection"),
      kind: "url",
      pattern: undefined,
    })
    assert.strictEqual(descriptorOf(fieldAt(1)).kind, "secret")
    assert.deepStrictEqual(descriptorOf(fieldAt(2)), {
      name: "limit",
      label: literal("Limit"),
      required: false,
      kind: "number",
      min: 1,
      max: undefined,
      step: undefined,
      unit: literal("MR"),
    })
  })
})
