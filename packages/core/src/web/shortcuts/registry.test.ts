// @vitest-environment happy-dom
import type { HeldKey, ShortcutSpec } from "@daive/sdk/web"
import { afterEach, assert, beforeEach, describe, it } from "@effect/vitest"
import {
  listenToShortcuts,
  registeredShortcuts,
  registerShortcut,
  subscribeShortcuts,
} from "./registry.ts"

const spec = (extra: Partial<ShortcutSpec> = {}): ShortcutSpec => ({
  id: "acme.x",
  keys: ["x"],
  scope: "global",
  group: { literal: "Acme" },
  label: { literal: "X" },
  run: () => {},
  ...extra,
})

describe("shortcuts registry", () => {
  it("keeps a shortcut until its remover is called, and tells its listeners", () => {
    const one = spec()
    let calls = 0
    const stop = subscribeShortcuts(() => {
      calls++
    })
    const before = registeredShortcuts()
    const remove = registerShortcut(one)
    assert.isTrue(registeredShortcuts().includes(one))
    assert.notStrictEqual(registeredShortcuts(), before)
    remove()
    remove()
    assert.isFalse(registeredShortcuts().includes(one))
    assert.strictEqual(calls, 2)
    stop()
  })
})

describe("a shortcut held", () => {
  let stop: () => void = () => {}
  const removers: Array<() => void> = []
  beforeEach(() => {
    stop = listenToShortcuts()
  })
  afterEach(() => {
    stop()
    for (const remove of removers.splice(0)) remove()
  })

  const down = (key: string, code: string, init: KeyboardEventInit = {}) =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key, code, cancelable: true, ...init }))
  const up = (key: string, code: string) =>
    window.dispatchEvent(new KeyboardEvent("keyup", { key, code }))

  /** Registers a held shortcut and gives what its presses and their ends were. */
  const held = (extra: Partial<ShortcutSpec> = {}) => {
    const presses: Array<string> = []
    const ends: Array<HeldKey> = []
    const one = spec({
      run: () => presses.push("press"),
      onRelease: (end) => ends.push(end),
      ...extra,
    })
    const remove = registerShortcut(one)
    removers.push(remove)
    return { presses, ends, remove }
  }

  it("ends when its key comes up, once", () => {
    const { presses, ends } = held()
    down("x", "KeyX")
    up("x", "KeyX")
    up("x", "KeyX")
    assert.deepStrictEqual(presses, ["press"])
    assert.strictEqual(ends.length, 1)
    assert.isFalse(ends[0]?.lost)
    assert.isFalse(ends[0]?.used)
    assert.isFalse(ends[0]?.clicked)
  })

  it("ends when one of its modifiers comes up first", () => {
    const { ends } = held({ keys: ["mod+digit5"] })
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
    down("5", "Digit5", mac ? { metaKey: true } : { ctrlKey: true })
    assert.strictEqual(ends.length, 0)
    up(mac ? "Meta" : "Control", mac ? "MetaLeft" : "ControlLeft")
    assert.strictEqual(ends.length, 1)
    assert.isFalse(ends[0]?.lost)
  })

  it("is lost on blur, on a hidden page and when the shortcut is removed", () => {
    const { ends, remove } = held()
    down("x", "KeyX")
    window.dispatchEvent(new Event("blur"))
    down("x", "KeyX")
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true })
    document.dispatchEvent(new Event("visibilitychange"))
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true })
    down("x", "KeyX")
    remove()
    assert.deepStrictEqual(
      ends.map((end) => end.lost),
      [true, true, true],
    )
  })

  it("tells another key apart from a click", () => {
    const { ends } = held()
    down("x", "KeyX")
    down("a", "KeyA")
    up("x", "KeyX")
    down("x", "KeyX")
    window.dispatchEvent(new Event("pointerdown"))
    up("x", "KeyX")
    assert.deepStrictEqual(
      ends.map(({ used, clicked }) => ({ used, clicked })),
      [
        { used: true, clicked: false },
        { used: false, clicked: true },
      ],
    )
  })

  it("ignores the repeat of a held key, and only of one with onRelease", () => {
    const { presses } = held()
    down("x", "KeyX")
    down("x", "KeyX", { repeat: true })
    down("x", "KeyX", { repeat: true })
    up("x", "KeyX")
    assert.deepStrictEqual(presses, ["press"])

    let walks = 0
    removers.push(registerShortcut(spec({ id: "acme.walk", keys: ["]"], run: () => walks++ })))
    down("]", "BracketRight")
    down("]", "BracketRight", { repeat: true })
    assert.strictEqual(walks, 2)
  })

  it("binds the right Alt alone when held, in a field too", () => {
    const { presses, ends } = held({ keys: ["right-alt"], hold: true })
    const field = document.createElement("textarea")
    document.body.append(field)
    field.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Alt",
        code: "AltRight",
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    )
    down("Alt", "AltLeft", { altKey: true })
    up("Alt", "AltRight")
    field.remove()
    assert.deepStrictEqual(presses, ["press"])
    // The left Alt pressed meanwhile was another key.
    assert.isTrue(ends[0]?.used)
  })
})
