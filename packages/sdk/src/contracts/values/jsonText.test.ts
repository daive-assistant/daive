import { assert, describe, it } from "@effect/vitest"
import { readJsonText } from "./jsonText.ts"

describe("a JSON text", () => {
  it("is read with the line of each value", () => {
    const read = readJsonText('{\n  "a": [\n    1,\n    { "b": "x\\n\\u00e9" }\n  ]\n}\n')
    if (read._tag !== "Json") return assert.fail(read._tag)
    assert.deepStrictEqual(read.value, { a: [1, { b: "x\né" }] })
    assert.deepStrictEqual(["", "a", "a.0", "a.1.b", "a.1.gone"].map(read.lineOf), [1, 2, 3, 4, 4])
  })

  it("says where it stops being JSON", () => {
    assert.deepStrictEqual(readJsonText('{\n  "a": 1,\n}'), { _tag: "NotJson", line: 3, column: 1 })
    assert.deepStrictEqual(readJsonText("{} x"), { _tag: "NotJson", line: 1, column: 4 })
    assert.deepStrictEqual(readJsonText(""), { _tag: "NotJson", line: 1, column: 1 })
    assert.strictEqual(readJsonText("{'a': 1}")._tag, "NotJson")
    assert.strictEqual(readJsonText("[01]")._tag, "NotJson")
    assert.strictEqual(readJsonText("{1: 2}")._tag, "NotJson")
  })

  it("says a name written twice, which JSON.parse silently drops", () => {
    assert.deepStrictEqual(readJsonText('{\n  "a": 1,\n  "a": 2\n}'), {
      _tag: "Twice",
      name: "a",
      line: 3,
    })
  })

  it("agrees with JSON.parse", () => {
    for (const text of [
      "1",
      "-0.5e+3",
      '"a\\"b"',
      " [ ] ",
      "{ }",
      "null",
      "[true,false]",
      "nul",
      "[1 2]",
      "[,]",
      '"\t"',
      "1.",
      "+1",
    ]) {
      let value: unknown
      let valid = true
      try {
        value = JSON.parse(text)
      } catch {
        valid = false
      }
      const read = readJsonText(text)
      assert.strictEqual(read._tag === "Json", valid, text)
      if (read._tag === "Json") assert.deepStrictEqual(read.value, value)
    }
  })
})
