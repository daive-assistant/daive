import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { KeyedChange, keyedAfter, keyedDiff } from "./KeyedChange.ts"

interface Item {
  readonly id: string
  readonly value: number
}

const mapOf = (...items: ReadonlyArray<Item>) =>
  new Map(items.map((item) => [item.id, item] as const))
const same = (a: Item, b: Item) => a.value === b.value

describe("KeyedChange", () => {
  it("keyedAfter(before, keyedDiff(before, after)) is after", () => {
    const before = mapOf({ id: "a", value: 1 }, { id: "b", value: 2 }, { id: "c", value: 3 })
    const after = mapOf({ id: "a", value: 1 }, { id: "c", value: 4 }, { id: "d", value: 5 })
    const change = keyedDiff(before, after, same)
    assert.isNotNull(change)
    assert.deepStrictEqual(
      change?.put.map((item) => item.id),
      ["c", "d"],
    )
    assert.deepStrictEqual(change?.gone, ["b"])
    const rebuilt = change === null ? before : keyedAfter(before, change)
    assert.deepStrictEqual([...rebuilt.entries()].toSorted(), [...after.entries()].toSorted())
  })

  it("tells nothing when nothing changed", () => {
    const held = mapOf({ id: "a", value: 1 })
    assert.isNull(keyedDiff(held, mapOf({ id: "a", value: 1 }), same))
  })

  it("forgets what it held on a reset", () => {
    const held = mapOf({ id: "a", value: 1 })
    const after = keyedAfter(held, { reset: true, put: [{ id: "b", value: 2 }], gone: [] })
    assert.deepStrictEqual([...after.keys()], ["b"])
  })

  it("is a schema of its items", () => {
    const schema = KeyedChange(Schema.Struct({ id: Schema.String, value: Schema.Number }))
    const decoded = Schema.decodeUnknownSync(schema)({
      reset: false,
      put: [{ id: "a", value: 1 }],
      gone: ["b"],
    })
    assert.deepStrictEqual(decoded.gone, ["b"])
  })
})
