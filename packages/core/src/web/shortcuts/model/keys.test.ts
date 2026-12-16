import { describe, expect, it } from "vitest"
import { CORE_BINDINGS } from "./bindings.ts"
import {
  type Binding,
  conflictsOf,
  displayOf,
  type KeyPress,
  parseKeys,
  pressKey,
  SEQUENCE_MS,
} from "./keys.ts"

const binding = (id: string, keys: string): Binding => ({ id, keys: parseKeys(keys) })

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

  it("lets a key that breaks a sequence count as itself", () => {
    const first = pressKey(bindings, null, press("g", { at: 0 }))
    expect(pressKey(bindings, first.pending, press("c", { at: 10 })).match?.id).toBe("newSession")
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
