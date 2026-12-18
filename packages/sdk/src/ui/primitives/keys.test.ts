import { describe, expect, it } from "vitest"
import { keyParts } from "./keys.ts"

describe("keyParts", () => {
  it("shows Mod as ⌘ on a Mac and Ctrl elsewhere, with the name a reader speaks", () => {
    expect(keyParts("Mod+Enter", true)).toEqual([
      { glyph: "⌘", name: "keyMod" },
      { glyph: "↵", name: "keyEnter" },
    ])
    expect(keyParts("Mod+Enter", false)).toEqual([
      { glyph: "Ctrl", name: "keyCtrl" },
      { glyph: "↵", name: "keyEnter" },
    ])
  })

  it("names Alt Option on a Mac", () => {
    expect(keyParts("Alt+Shift+k", true)).toEqual([
      { glyph: "⌥", name: "keyOption" },
      { glyph: "⇧", name: "keyShift" },
      { glyph: "K", name: null },
    ])
    expect(keyParts("Alt+k", false)[0]).toEqual({ glyph: "Alt", name: "keyAlt" })
  })

  it("names the right-hand modifiers held alone", () => {
    expect(keyParts("right-alt", true)).toEqual([{ glyph: "Right ⌥", name: "keyRightOption" }])
    expect(keyParts("right-alt", false)).toEqual([{ glyph: "Right Alt", name: "keyRightAlt" }])
    expect(keyParts("right-meta", true)).toEqual([{ glyph: "Right ⌘", name: "keyRightCommand" }])
  })

  it("keeps a plus key and a single symbol", () => {
    expect(keyParts("Mod++", true).map((part) => part.glyph)).toEqual(["⌘", "+"])
    expect(keyParts("+", false).map((part) => part.glyph)).toEqual(["+"])
    expect(keyParts("Shift+?", false).map((part) => part.glyph)).toEqual(["Shift", "?"])
    expect(keyParts("/", true)).toEqual([{ glyph: "/", name: null }])
  })
})
