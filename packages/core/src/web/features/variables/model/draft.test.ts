import type { FieldType } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  draftOfNew,
  fitted,
  isDirty,
  isUnread,
  readsOtherwise,
  setDescription,
  setText,
  setType,
  setValue,
  textOfValue,
  typedName,
} from "./draft.ts"

describe("the draft of a variable", () => {
  it("writes a name as code does", () => {
    assert.strictEqual(typedName("backend devs"), "backendDevs")
    assert.strictEqual(typedName("équipe-api"), "equipeApi")
    // The space stays until the next letter: it is what I am typing.
    assert.strictEqual(typedName("backend "), "backend ")
  })

  it("takes what I write by hand once it is JSON, and keeps it as I wrote it", () => {
    const start = setValue(draftOfNew(), ["ada"])
    const half = setText(start, '["ada", ')
    assert.isTrue(isUnread(half))
    assert.isTrue(isDirty(half))
    assert.deepStrictEqual(half.document.value, ["ada"])
    const whole = setText(half, '["ada","grace"]')
    assert.isFalse(isUnread(whole))
    assert.deepStrictEqual(whole.document.value, ["ada", "grace"])
    assert.strictEqual(textOfValue(whole), '["ada","grace"]')
    assert.isTrue(isUnread(setText(start, '{"a": 1, "a": 2}')))
  })

  it("asks for my yes elsewhere only for another type or value", () => {
    assert.isFalse(readsOtherwise(setDescription(draftOfNew(), "Who reviews")))
    assert.isTrue(readsOtherwise(setValue(draftOfNew(), ["ada"])))
    assert.isTrue(readsOtherwise(setType(draftOfNew(), { list: "url" })))
  })

  it("makes a value follow its type as far as it can", () => {
    const person: FieldType = { record: { login: "string", age: "integer" }, required: ["login"] }
    const ada = { login: "ada", age: 36 }
    assert.deepStrictEqual(fitted("string", { list: "string" }, "ada"), ["ada"])
    assert.strictEqual(fitted({ list: "string" }, "string", ["ada", "grace"]), "ada")
    assert.strictEqual(fitted("integer", "string", 3), "3")
    assert.strictEqual(fitted("string", "boolean", "ada"), false)
    assert.isNull(fitted("string", "integer", "ada"))
    // Renamed, then removed.
    assert.deepStrictEqual(fitted(person, { record: { name: "string", age: "integer" } }, ada), {
      name: "ada",
      age: 36,
    })
    assert.deepStrictEqual(
      fitted({ list: person }, { list: { record: { login: "string" } } }, [ada]),
      [{ login: "ada" }],
    )
  })
})
