import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { geometryOf } from "./cells.ts"
import { bySizeNow, OPENS_ALONE, opensAlone, restOf } from "./shape.ts"

const BOX = { width: 1330, height: 790 }

const restFor = (count: number) =>
  restOf(
    geometryOf(Array.from({ length: count }, (_, seat) => `n${seat}`)),
    BOX,
  )

describe("open by size", () => {
  it("opens one, two and three tiles alone in 1 330 × 790, never four", () => {
    assert.isTrue(opensAlone(1, restFor(1)))
    assert.isTrue(opensAlone(2, restFor(2)))
    assert.isTrue(opensAlone(3, restFor(3)))
    assert.isFalse(opensAlone(4, restFor(4)))
    assert.deepStrictEqual(
      { width: Math.round(restFor(4).width), height: Math.round(restFor(4).height) },
      { width: 659, height: 389 },
    )
  })

  it("never opens alone in a box too small to read a conversation", () => {
    assert.isFalse(opensAlone(1, { width: 399, height: 790 }))
    assert.isFalse(opensAlone(1, { width: 1330, height: 359 }))
  })

  it.prop(
    "never opens more than OPENS_ALONE, and keeps what it was unless at rest",
    [
      Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 60 })),
      Schema.Boolean,
      Schema.Boolean,
    ],
    ([tiles, was, atRest]) => {
      const rest = restFor(tiles)
      const now = bySizeNow(was, { tiles, rest, atRest })
      if (atRest) assert.strictEqual(now, opensAlone(tiles, rest))
      else assert.strictEqual(now, was)
      if (opensAlone(tiles, rest)) assert.isAtMost(tiles, OPENS_ALONE)
    },
  )
})
