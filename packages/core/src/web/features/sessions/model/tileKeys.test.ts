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

  it("opens what the last answer did with r, once it shows its line", () => {
    assert.strictEqual(tileKeyAction(press("r", { receipt: true })), "receipt")
    assert.isNull(tileKeyAction(press("r")))
    assert.isNull(tileKeyAction(press("r", { receipt: true, typing: true })))
    assert.isNull(tileKeyAction(press("R", { receipt: true, shift: true })))
    assert.isNull(tileKeyAction(press("r", { receipt: true, mod: true })))
  })

  it("runs the check again with Shift+R, once the receipt is open on one", () => {
    assert.strictEqual(tileKeyAction(press("R", { shift: true, rerun: true })), "rerun")
    assert.isNull(tileKeyAction(press("R", { shift: true })))
    assert.isNull(tileKeyAction(press("R", { shift: true, rerun: true, typing: true })))
    assert.isNull(tileKeyAction(press("R", { shift: true, rerun: true, mod: true })))
    assert.isNull(tileKeyAction(press("R", { shift: true, rerun: true, alt: true })))
    assert.isNull(tileKeyAction(press("r", { rerun: true })))
  })

  it("takes the keys of the line « Now » outside a field, as the page does", () => {
    assert.strictEqual(tileKeyAction(press("i")), "composer")
    assert.strictEqual(tileKeyAction(press(".")), "needsMe")
    assert.strictEqual(tileKeyAction(press("b")), "background")
    assert.strictEqual(tileKeyAction(press("w")), "work")
    assert.isNull(tileKeyAction(press("b", { typing: true })))
    assert.isNull(tileKeyAction(press("w", { mod: true })))
    assert.isNull(tileKeyAction(press("w", { alt: true })))
  })

  it("goes to the next density with v, outside a field", () => {
    assert.strictEqual(tileKeyAction(press("v")), "density")
    assert.isNull(tileKeyAction(press("v", { typing: true })))
    assert.isNull(tileKeyAction(press("v", { mod: true })))
    assert.isNull(tileKeyAction(press("V", { shift: true })))
  })

  it("leaves any other key alone", () => {
    assert.isNull(tileKeyAction(press("Escape")))
    assert.isNull(tileKeyAction(press("[", { mod: true })))
  })
})
