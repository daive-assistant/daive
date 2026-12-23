import { assert, describe, it } from "@effect/vitest"
import { keyInput, leaves, mouseInput, pastedInputs, queued } from "./keys.ts"

const none = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }
const mouse = { ...none, clientX: 110, clientY: 70, button: 0, buttons: 0, detail: 0 }
const shown = { left: 10, top: 20, width: 640 }

describe("my inputs on the page", () => {
  it("place a click in page pixels", () => {
    const click = mouseInput("down", { ...mouse, detail: 1 }, shown, { width: 1280 })
    assert.deepInclude(click, { x: 200, y: 100, button: "left", clicks: 1 })
  })

  it("write a character, send with Enter, and write nothing for a shortcut", () => {
    assert.deepInclude(keyInput("down", { ...none, key: "é", code: "Digit2" }), { text: "é" })
    assert.deepInclude(keyInput("down", { ...none, key: "Enter", code: "Enter" }), { text: "\r" })
    assert.deepInclude(keyInput("down", { ...none, metaKey: true, key: "a", code: "KeyA" }), {
      text: "",
      modifiers: 4,
    })
    assert.strictEqual(pastedInputs("ab").length, 4)
  })

  it("keep ⌥B for Daive, and the last of the moves", () => {
    assert.isTrue(leaves({ ...none, altKey: true, code: "KeyB" }))
    const move = (x: number) => mouseInput("move", { ...mouse, clientX: x }, shown, { width: 640 })
    assert.deepStrictEqual(queued([move(20)], [move(30), move(40)]), [move(40)])
  })
})
