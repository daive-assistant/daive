import { describe, expect, it } from "vitest"
import { type DeskPress, deskKeyAction } from "./deskKeys.ts"

const press = (key: string, more: Partial<DeskPress> = {}): DeskPress => ({
  key,
  mod: false,
  alt: false,
  shift: false,
  repeat: false,
  settling: false,
  onRow: true,
  typing: false,
  ...more,
})

describe("deskKeyAction", () => {
  it("moves with j and k anywhere, with the arrows on a line only", () => {
    expect(deskKeyAction(press("j"))).toBe("next")
    expect(deskKeyAction(press("k", { onRow: false }))).toBe("previous")
    expect(deskKeyAction(press("ArrowDown"))).toBe("next")
    expect(deskKeyAction(press("ArrowUp", { onRow: false }))).toBeNull()
  })

  it("opens a line with Enter on it, its page with Shift+Enter, and leaves Enter to a button", () => {
    expect(deskKeyAction(press("Enter"))).toBe("toggle")
    expect(deskKeyAction(press("Enter", { onRow: false }))).toBeNull()
    expect(deskKeyAction(press("Enter", { shift: true, onRow: false }))).toBe("openPage")
    expect(deskKeyAction(press("Enter", { mod: true }))).toBeNull()
  })

  it("ignores a key held down, and done right after an answer", () => {
    expect(deskKeyAction(press("d", { repeat: true }))).toBeNull()
    expect(deskKeyAction(press("Enter", { repeat: true }))).toBeNull()
    expect(deskKeyAction(press("d", { settling: true }))).toBeNull()
    expect(deskKeyAction(press("d"))).toBe("done")
    expect(deskKeyAction(press("u"))).toBe("admit")
    expect(deskKeyAction(press("s"))).toBe("snooze")
    expect(deskKeyAction(press("s", { settling: true }))).toBeNull()
    expect(deskKeyAction(press("s", { typing: true }))).toBeNull()
  })

  it("leaves the keys of a field to it, but Escape, which goes back to the card", () => {
    expect(deskKeyAction(press("j", { typing: true }))).toBeNull()
    expect(deskKeyAction(press("Enter", { typing: true, shift: true }))).toBeNull()
    expect(deskKeyAction(press("Escape", { typing: true }))).toBe("toCard")
    expect(deskKeyAction(press("Escape", { onRow: false }))).toBe("close")
  })

  it("leaves a key with a modifier to whoever has it", () => {
    expect(deskKeyAction(press("j", { mod: true }))).toBeNull()
    expect(deskKeyAction(press("d", { alt: true }))).toBeNull()
    expect(deskKeyAction(press("D", { shift: true }))).toBeNull()
  })
})
