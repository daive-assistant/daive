import { describe, expect, it } from "vitest"
import { CORE_BINDINGS } from "./bindings.ts"
import {
  type Binding,
  conflictsOf,
  displayOf,
  endsHold,
  heldModifiersOf,
  type KeyEventLike,
  type KeyPress,
  modifiersOf,
  parseKeys,
  physicalOf,
  pressKey,
  SEQUENCE_MS,
} from "./keys.ts"

const binding = (id: string, keys: string, hold?: boolean): Binding => ({
  id,
  keys: parseKeys(keys),
  hold,
})

const event = (key: string, code: string, extra: Partial<KeyEventLike> = {}): KeyEventLike => ({
  key,
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...extra,
})

const press = (key: string, extra: Partial<KeyPress> = {}): KeyPress => ({
  key,
  mod: false,
  alt: false,
  shift: false,
  inField: false,
  inDialog: false,
  at: 0,
  ...extra,
})

describe("parseKeys", () => {
  it("reads a chord, a sequence and the plus key", () => {
    expect(parseKeys("mod+k")).toEqual([{ key: "k", mod: true, alt: false, shift: false }])
    expect(parseKeys("g s")).toEqual([
      { key: "g", mod: false, alt: false, shift: false },
      { key: "s", mod: false, alt: false, shift: false },
    ])
    expect(parseKeys("?")).toEqual([{ key: "?", mod: false, alt: false, shift: false }])
    expect(parseKeys("mod++")).toEqual([{ key: "+", mod: true, alt: false, shift: false }])
    expect(parseKeys("Mod+B")).toEqual([{ key: "b", mod: true, alt: false, shift: false }])
  })

  it("says a binding as the sheet shows it", () => {
    expect(displayOf("mod+k")).toBe("Mod+K")
    expect(displayOf("?")).toBe("?")
    expect(displayOf("g s")).toEqual(["G", "S"])
    expect(displayOf("mod+enter")).toBe("Mod+Enter")
    expect(displayOf("shift+enter")).toBe("Shift+Enter")
    expect(displayOf("shift+r")).toBe("Shift+R")
    expect(displayOf("digit1")).toBe("1")
    expect(displayOf("alt+digit5")).toBe("Alt+5")
    expect(displayOf("right-alt")).toBe("right-alt")
    expect(displayOf("right-meta")).toBe("right-meta")
    expect(displayOf("f8")).toBe("F8")
  })

  it("keeps Shift with a letter, never with a printed sign", () => {
    expect(parseKeys("shift+r")).toEqual([{ key: "r", mod: false, alt: false, shift: true }])
    expect(parseKeys("shift+?")).toEqual([{ key: "?", mod: false, alt: false, shift: false }])
    expect(parseKeys("shift+digit5")).toEqual([
      { key: "digit5", mod: false, alt: false, shift: true },
    ])
  })
})

describe("physicalOf", () => {
  it("names the top row's digits and the keypad's alike, F8 and the right modifiers", () => {
    expect(physicalOf("Digit1")).toBe("digit1")
    expect(physicalOf("Numpad9")).toBe("digit9")
    expect(physicalOf("F8")).toBe("f8")
    expect(physicalOf("MetaRight")).toBe("right-meta")
    expect(physicalOf("ControlRight")).toBe("right-ctrl")
    expect(physicalOf("AltRight")).toBe("right-alt")
    expect(physicalOf("AltLeft")).toBeNull()
    expect(physicalOf("KeyA")).toBeNull()
    expect(physicalOf(undefined)).toBeNull()
  })
})

describe("modifiersOf", () => {
  it("leaves out the modifier the event is", () => {
    expect(modifiersOf(event("Alt", "AltRight", { altKey: true }), true)).toEqual({
      mod: false,
      alt: false,
      shift: false,
    })
    expect(modifiersOf(event("Meta", "MetaRight", { metaKey: true }), true).mod).toBe(false)
    expect(modifiersOf(event("k", "KeyK", { metaKey: true }), true).mod).toBe(true)
    expect(modifiersOf(event("k", "KeyK", { ctrlKey: true }), false).mod).toBe(true)
    // The other one of Ctrl and ⌘ counts as Alt.
    expect(modifiersOf(event("k", "KeyK", { ctrlKey: true }), true).alt).toBe(true)
  })
})

describe("pressKey", () => {
  const bindings = [
    binding("palette", "mod+k"),
    binding("sheet", "?"),
    binding("newSession", "c"),
    binding("goSessions", "g s"),
  ]

  it("finds a single key and a chord", () => {
    expect(pressKey(bindings, null, press("?")).match?.id).toBe("sheet")
    expect(pressKey(bindings, null, press("K", { mod: true })).match?.id).toBe("palette")
    expect(pressKey(bindings, null, press("C")).match?.id).toBe("newSession")
  })

  it("lets a chord with mod work in a field, never a plain key", () => {
    expect(pressKey(bindings, null, press("k", { mod: true, inField: true })).match?.id).toBe(
      "palette",
    )
    expect(pressKey(bindings, null, press("c", { inField: true })).match).toBeNull()
  })

  it("ignores everything inside a dialog", () => {
    expect(pressKey(bindings, null, press("?", { inDialog: true })).match).toBeNull()
    expect(pressKey(bindings, null, press("k", { mod: true, inDialog: true })).match).toBeNull()
  })

  it("ignores Alt and unknown keys", () => {
    expect(pressKey(bindings, null, press("c", { alt: true })).match).toBeNull()
    expect(pressKey(bindings, null, press("z")).match).toBeNull()
  })

  it("completes a sequence within its time, and drops it after", () => {
    const first = pressKey(bindings, null, press("g", { at: 1000 }))
    expect(first.match).toBeNull()
    expect(first.pending).not.toBeNull()
    expect(pressKey(bindings, first.pending, press("s", { at: 1500 })).match?.id).toBe("goSessions")
    const late = pressKey(bindings, first.pending, press("s", { at: 1000 + SEQUENCE_MS + 1 }))
    expect(late.match).toBeNull()
  })

  it("ends `g w` before `w` alone, and lets `w` alone go to the tasks", () => {
    const both = [binding("goWorkspaces", "g w"), binding("sessionWork", "w")]
    const first = pressKey(both, null, press("g", { at: 1000 }))
    expect(first.match).toBeNull()
    expect(pressKey(both, first.pending, press("w", { at: 1200 })).match?.id).toBe("goWorkspaces")
    expect(pressKey(both, null, press("w", { at: 3000 })).match?.id).toBe("sessionWork")
    // The page's keys come from the core's table: `w` and `g w` are both in it.
    const ids = CORE_BINDINGS.map((one) => one.id)
    expect(ids).toContain("sessionWork")
    expect(ids).toContain("goWorkspaces")
  })

  it("tells Shift with a letter from the letter alone", () => {
    const both = [binding("rerun", "shift+r"), binding("receipt", "r")]
    expect(pressKey(both, null, press("R", { shift: true })).match?.id).toBe("rerun")
    expect(pressKey(both, null, press("r")).match?.id).toBe("receipt")
    // Caps Lock types `R` without Shift: still the letter alone.
    expect(pressKey(both, null, press("R")).match?.id).toBe("receipt")
    expect(pressKey([binding("receipt", "r")], null, press("R", { shift: true })).match).toBeNull()
    // A printed sign already says its Shift.
    expect(pressKey(bindings, null, press("?", { shift: true })).match?.id).toBe("sheet")
  })

  it("opens the next thread on `t` and the previous on `Shift+T`, both in the core's table", () => {
    const both = [binding("sessionNextThread", "t"), binding("sessionPreviousThread", "shift+t")]
    expect(pressKey(both, null, press("t")).match?.id).toBe("sessionNextThread")
    expect(pressKey(both, null, press("T", { shift: true })).match?.id).toBe(
      "sessionPreviousThread",
    )
    expect(pressKey(both, null, press("t", { inField: true })).match).toBeNull()
    const ids = CORE_BINDINGS.map((one) => one.id)
    expect(ids).toContain("sessionNextThread")
    expect(ids).toContain("sessionPreviousThread")
  })

  it("reads a physical key whatever it types, the keypad's too", () => {
    const digits = [binding("one", "digit1"), binding("five", "alt+digit5")]
    // A French keyboard types `&` on the key of 1.
    expect(pressKey(digits, null, press("&", { code: "Digit1" })).match?.id).toBe("one")
    expect(pressKey(digits, null, press("1", { code: "Numpad1" })).match?.id).toBe("one")
    expect(pressKey(digits, null, press("(", { code: "Digit5", alt: true })).match?.id).toBe("five")
    expect(pressKey(digits, null, press("(", { code: "Digit5" })).match).toBeNull()
    expect(pressKey(digits, null, press("%", { code: "Digit5", shift: true })).match).toBeNull()
    expect(pressKey([binding("f8", "f8")], null, press("F8", { code: "F8" })).match?.id).toBe("f8")
  })

  it("reads shift+digit5 and alt+digit5 as digit5 with their modifiers, held or pressed", () => {
    // A French keyboard: Shift types `5` on the key of `(`; Alt (⌥ on macOS) types `{`.
    const shifted = press("5", { code: "Digit5", shift: true })
    const alted = press("{", { code: "Digit5", alt: true })
    for (const hold of [false, true]) {
      const five = [
        binding("five", "digit5", hold),
        binding("shiftFive", "shift+digit5", hold),
        binding("altFive", "alt+digit5", hold),
      ]
      expect(pressKey(five, null, press("(", { code: "Digit5" })).match?.id).toBe("five")
      expect(pressKey(five, null, shifted).match?.id).toBe("shiftFive")
      expect(pressKey(five, null, alted).match?.id).toBe("altFive")
      expect(pressKey(five, null, press("5", { code: "Numpad5", shift: true })).match?.id).toBe(
        "shiftFive",
      )
      expect(
        pressKey(five, null, press("{", { code: "Digit5", alt: true, shift: true })).match,
      ).toBeNull()
    }
  })

  it("binds a modifier alone only when held, in a field too, never in a dialog", () => {
    const right = press("Alt", { code: "AltRight" })
    expect(pressKey([binding("talk", "right-alt", true)], null, right).match?.id).toBe("talk")
    expect(
      pressKey([binding("talk", "right-alt", true)], null, { ...right, inField: true }).match?.id,
    ).toBe("talk")
    expect(
      pressKey([binding("talk", "right-alt", true)], null, { ...right, inDialog: true }).match,
    ).toBeNull()
    expect(pressKey([binding("talk", "right-alt")], null, right).match).toBeNull()
    // The left one is not the right one.
    expect(
      pressKey([binding("talk", "right-alt", true)], null, press("Alt", { code: "AltLeft" })).match,
    ).toBeNull()
  })

  it("keeps a sequence waiting across a modifier pressed alone", () => {
    const first = pressKey(bindings, null, press("g", { at: 0 }))
    const shift = pressKey(bindings, first.pending, press("Shift", { code: "ShiftLeft", at: 5 }))
    expect(shift.pending).toEqual(first.pending)
    expect(pressKey(bindings, shift.pending, press("s", { at: 10 })).match?.id).toBe("goSessions")
  })

  it("lets a key that breaks a sequence count as itself", () => {
    const first = pressKey(bindings, null, press("g", { at: 0 }))
    expect(pressKey(bindings, first.pending, press("c", { at: 10 })).match?.id).toBe("newSession")
  })
})

describe("endsHold", () => {
  it("ends on the key's own release or one of its modifiers, never another key", () => {
    const hold = {
      code: "Digit5",
      modifiers: heldModifiersOf(event("5", "Digit5", { metaKey: true })),
    }
    expect(hold.modifiers).toEqual(["Meta"])
    expect(endsHold(hold, { key: "5", code: "Digit5" })).toBe(true)
    expect(endsHold(hold, { key: "Meta", code: "MetaLeft" })).toBe(true)
    expect(endsHold(hold, { key: "a", code: "KeyA" })).toBe(false)
    expect(endsHold(hold, { key: "Shift", code: "ShiftLeft" })).toBe(false)
  })

  it("does not count a modifier held alone as held with itself", () => {
    expect(heldModifiersOf(event("Alt", "AltRight", { altKey: true }))).toEqual([])
  })
})

describe("conflictsOf", () => {
  it("finds the same keys and a key that starts a sequence", () => {
    expect(conflictsOf([binding("a", "c"), binding("b", "C")])).toEqual([
      { keys: "C", ids: ["a", "b"] },
    ])
    expect(conflictsOf([binding("a", "g"), binding("b", "g s")])).toEqual([
      { keys: "G S", ids: ["a", "b"] },
    ])
    expect(conflictsOf([binding("a", "mod+k"), binding("b", "k")])).toEqual([])
  })

  it("finds none among the global shortcuts of the core", () => {
    const globals = CORE_BINDINGS.filter((entry) => entry.scope === "global").flatMap((entry) =>
      entry.keys.map((keys) => binding(entry.id, keys)),
    )
    expect(globals.length).toBeGreaterThan(3)
    expect(conflictsOf(globals)).toEqual([])
  })
})
