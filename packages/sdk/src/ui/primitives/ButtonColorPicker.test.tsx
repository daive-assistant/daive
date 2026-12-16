// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { byText, cleanup, click, render } from "../internal/testRender.tsx"
import { ButtonColorPicker } from "./ButtonColorPicker.tsx"
import { BUTTON_COLORS, buttonColorLook, buttonColorOf } from "./buttonColors.ts"

afterEach(cleanup)

describe("ButtonColorPicker", () => {
  it("checks the chosen color, violet for none or one it does not know", async () => {
    const { container, rerender } = await render(
      <ButtonColorPicker value="sky" onChange={() => {}} />,
    )
    const checked = () =>
      container.querySelector('[role="radio"][aria-checked="true"]')?.getAttribute("aria-label")
    expect(container.querySelectorAll('[role="radio"]')).toHaveLength(BUTTON_COLORS.length)
    expect(checked()).toBe("Sky")
    await rerender(<ButtonColorPicker value={null} onChange={() => {}} />)
    expect(checked()).toBe("Violet (default)")
    await rerender(<ButtonColorPicker value="beige" onChange={() => {}} />)
    expect(checked()).toBe("Violet (default)")
  })

  it("picks a color, and violet as the default, `null`", async () => {
    const onChange = vi.fn()
    const { container } = await render(<ButtonColorPicker value="sky" onChange={onChange} />)
    await click(byText(container, '[role="radio"]', "Emerald"))
    expect(onChange).toHaveBeenLastCalledWith("emerald")
    await click(byText(container, '[role="radio"]', "Violet"))
    expect(onChange).toHaveBeenLastCalledWith(null)
  })
})

describe("buttonColorLook", () => {
  it("draws a color it knows, violet for another", () => {
    expect(buttonColorLook("sky")).toContain("bg-button-sky")
    expect(buttonColorLook("beige")).toContain("bg-button-violet")
    expect(buttonColorOf(undefined)).toBe("violet")
  })
})
