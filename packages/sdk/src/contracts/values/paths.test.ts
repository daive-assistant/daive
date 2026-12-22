import { describe, expect, it } from "vitest"
import type { FieldType } from "./FieldType.ts"
import { alwaysAt, typeAt, valueAt } from "./paths.ts"

const PEOPLE: FieldType = {
  list: { record: { name: "string", tags: { list: "string" } }, required: ["name"] },
}

describe("valueAt", () => {
  it("reads a field, a field of each of a list, and how many there are", () => {
    const people = [{ name: "Ada", tags: ["a", "b"] }, { name: "Bob" }, { name: "Cy", tags: ["c"] }]
    expect(valueAt({ a: { b: 1 } }, ["a", "b"])).toBe(1)
    expect(valueAt(people, ["name"])).toEqual(["Ada", "Bob", "Cy"])
    expect(valueAt(people, ["count"])).toBe(3)
    expect(valueAt(people, ["tags"])).toEqual(["a", "b", null, "c"])
  })

  it("reads what the value holds, nothing it inherits", () => {
    for (const name of ["constructor", "toString", "__proto__", "missing"]) {
      expect(valueAt({ a: 1 }, [name]), name).toBe(null)
    }
  })
})

describe("typeAt and alwaysAt", () => {
  it("say what valueAt gives, and whether it always does", () => {
    expect(typeAt(PEOPLE, ["name"])).toEqual({ list: "string" })
    expect(typeAt(PEOPLE, ["tags"])).toEqual({ list: "string" })
    expect(typeAt(PEOPLE, ["count"])).toBe("integer")
    expect(typeAt(PEOPLE, ["constructor"])).toBe(null)
    expect(alwaysAt(PEOPLE, ["name"])).toBe(true)
    expect(alwaysAt(PEOPLE, ["tags"])).toBe(false)
  })
})
