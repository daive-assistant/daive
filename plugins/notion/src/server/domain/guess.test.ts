import { assert, describe, it } from "@effect/vitest"
import type { PropertyInfo } from "../../shared/index.ts"
import { goneOf, guessShow, guessUse } from "./guess.ts"

const property = (id: string, type: string): PropertyInfo => ({ id, name: id, type, options: [] })
const TASKS = [
  property("title", "title"),
  property("priority", "select"),
  property("st", "status"),
  property("st2", "status"),
  property("who", "people"),
  property("due", "date"),
  property("id", "unique_id"),
  property("team", "select"),
  property("size", "select"),
  property("area", "select"),
]
const USE = { status: "st", person: "who", due: "due", key: "id" }
const NONE = { status: null, person: null, due: null, key: null }

describe("what a database is used for", () => {
  it("is guessed from the first property of each type", () => {
    assert.deepStrictEqual(guessUse(TASKS), USE)
    assert.deepStrictEqual(guessUse([property("title", "title")]), NONE)
  })

  it("shows a few choices besides", () => {
    assert.deepStrictEqual(guessShow(TASKS, USE), ["priority", "team", "size"])
    assert.deepStrictEqual(guessShow(TASKS, { ...USE, status: "team" }), [
      "priority",
      "size",
      "area",
    ])
  })

  it("says what is gone, or of another type now, never what was not used", () => {
    assert.deepStrictEqual(goneOf(TASKS, USE), [])
    assert.deepStrictEqual(goneOf(TASKS, NONE), [])
    const without = TASKS.filter(({ id }) => id !== "st").map((one) =>
      one.id === "due" ? property("due", "rich_text") : one,
    )
    assert.deepStrictEqual(goneOf(without, USE), ["status", "due"])
  })
})
