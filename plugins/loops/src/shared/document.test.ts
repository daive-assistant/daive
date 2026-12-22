import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { documentIssues, LoopDocument, nameFor } from "./document.ts"

const TESTS: LoopDocument = {
  version: 1,
  label: "Unit tests",
  goal: "Make the unit tests pass.",
  check: "sh check.sh",
  until: "# failed = 0",
  every: null,
  rounds: 20,
  hours: 8,
  dollars: 10,
  mode: "acceptEdits",
  isolated: false,
}

describe("documentIssues", () => {
  const at = (document: LoopDocument) => documentIssues(document).map((issue) => issue.at)

  it("says nothing of a whole loop, nor of a watch", () => {
    assert.deepStrictEqual(at(TESTS), [])
    assert.deepStrictEqual(at({ ...TESTS, check: null, until: null }), [])
  })

  it("names what is missing or out of bounds", () => {
    assert.deepStrictEqual(at({ ...TESTS, label: " ", goal: "" }), ["label", "goal"])
    assert.deepStrictEqual(at({ ...TESTS, check: null }), ["until"])
    assert.deepStrictEqual(at({ ...TESTS, rounds: 501, dollars: 0 }), ["rounds", "dollars"])
  })
})

describe("LoopDocument", () => {
  it("never reads a mode that skips permissions", () => {
    const read = Schema.is(LoopDocument)
    assert.isTrue(read(TESTS))
    assert.isFalse(read({ ...TESTS, mode: "bypassPermissions" }))
  })
})

describe("nameFor", () => {
  it("makes a file name of the label, never one taken nor the unnamed loop's", () => {
    assert.strictEqual(nameFor("Unit tests: été", new Set()), "unit-tests-ete")
    assert.strictEqual(nameFor("Unit tests", new Set(["unit-tests"])), "unit-tests-2")
    assert.strictEqual(nameFor("New", new Set()), "new-2")
    assert.strictEqual(nameFor("!!", new Set()), "loop")
  })
})
