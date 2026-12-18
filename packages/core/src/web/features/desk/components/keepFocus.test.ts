// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest"
import { giveFocusBack, keepFocus } from "./keepFocus.ts"

afterEach(() => {
  document.body.innerHTML = ""
})

describe("keepFocus", () => {
  it("gives the focus back to a message half written, its caret where it was", () => {
    const composer = document.createElement("textarea")
    composer.value = "Then rename the helper to "
    const other = document.createElement("button")
    document.body.append(composer, other)
    composer.focus()
    composer.setSelectionRange(10, 10)
    const kept = keepFocus()
    other.focus()
    composer.setSelectionRange(0, 0)
    giveFocusBack(kept)
    expect(document.activeElement).toBe(composer)
    expect(composer.selectionStart).toBe(10)
    expect(composer.selectionEnd).toBe(10)
    expect(composer.value).toBe("Then rename the helper to ")
  })

  it("keeps nothing when nothing has the focus, and gives nothing back to what is gone", () => {
    expect(keepFocus()).toBeNull()
    const field = document.createElement("input")
    document.body.append(field)
    field.focus()
    const kept = keepFocus()
    field.remove()
    expect(() => giveFocusBack(kept)).not.toThrow()
    expect(document.activeElement).not.toBe(field)
  })
})
