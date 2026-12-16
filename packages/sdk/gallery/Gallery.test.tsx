// @vitest-environment happy-dom
/**
 * Every component, rendered once: the gallery holds them all, in their variants and states.
 * A crash, a missing message or a React warning fails here.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "../src/ui/internal/testRender.tsx"
import { Gallery } from "./Gallery.tsx"

afterEach(cleanup)

describe("Gallery", () => {
  it("renders every component, without a React warning", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const { container } = await render(<Gallery />)
    expect(errors.mock.calls).toEqual([])
    errors.mockRestore()
    const text = container.textContent ?? ""
    expect(text).toContain("Components")
    // No message key left untranslated (keys are camelCase words with no space).
    expect(text).not.toMatch(/\bcomponents\.[a-z]/)
    expect(container.querySelectorAll("button").length).toBeGreaterThan(40)
    expect(container.querySelector("table")).not.toBeNull()
  })
})
