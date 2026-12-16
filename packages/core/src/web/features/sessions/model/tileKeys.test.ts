import { assert, describe, it } from "@effect/vitest"
import { type TileKey, tileKeyAction } from "./tileKeys.ts"

const press = (key: string, more: Partial<TileKey> = {}): TileKey => ({
  key,
  mod: false,
  alt: false,
  shift: false,
  typing: false,
  searchable: true,
  ...more,
})

describe("tileKeyAction", () => {
  it("moves through the turns with [ and ], with Option too", () => {
    assert.strictEqual(tileKeyAction(press("[")), "previous")
    assert.strictEqual(tileKeyAction(press("]", { alt: true })), "next")
  })

  it("leaves [ and ] to the field the person types in", () => {
    assert.isNull(tileKeyAction(press("[", { typing: true })))
  })

  it("searches the conversation with mod+f, once it has turns", () => {
    assert.strictEqual(tileKeyAction(press("f", { mod: true })), "search")
    assert.strictEqual(tileKeyAction(press("F", { mod: true, typing: true })), "search")
    assert.isNull(tileKeyAction(press("f", { mod: true, searchable: false })))
    assert.isNull(tileKeyAction(press("f", { mod: true, shift: true })))
  })

  it("leaves any other key alone", () => {
    assert.isNull(tileKeyAction(press("Escape")))
    assert.isNull(tileKeyAction(press("[", { mod: true })))
  })
})
