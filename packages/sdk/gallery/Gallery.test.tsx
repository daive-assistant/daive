// @vitest-environment happy-dom
/**
 * Every component, rendered once: the gallery holds them all, in their variants and states.
 * A crash, a missing message or a React warning fails here.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { CatalogRegistry } from "../src/i18n/index.ts"
import { I18nProvider } from "../src/i18n/react.tsx"
import { cleanup, render } from "../src/ui/internal/testRender.tsx"
import { galleryCatalogs } from "./catalogs.ts"
import { Gallery } from "./Gallery.tsx"

/** Every word the gallery shows; one missing warns, and fails below. */
const warnings: Array<string> = []
const registry = new CatalogRegistry({ warn: (message) => warnings.push(message) })
for (const catalog of galleryCatalogs) registry.register(catalog)

afterEach(cleanup)

describe("Gallery", () => {
  it("renders every component, without a React warning", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const { container } = await render(
      <I18nProvider language="en" registry={registry}>
        <Gallery />
      </I18nProvider>,
    )
    expect(errors.mock.calls).toEqual([])
    errors.mockRestore()
    const text = container.textContent ?? ""
    expect(text).toContain("Components")
    // No message key left untranslated (keys are camelCase words with no space).
    expect(text).not.toMatch(/\bcomponents\.[a-z]/)
    expect(container.querySelectorAll("button").length).toBeGreaterThan(40)
    expect(container.querySelector("table")).not.toBeNull()
    // The shared pieces: every state, in its words, and a row of each kind of work.
    for (const word of ["Held", "Working", "Needs me", "Waiting", "Done", "Failed", "Stopped"]) {
      expect(container.querySelector(`[role="img"][aria-label="${word}"]`)).not.toBeNull()
    }
    expect(container.querySelectorAll("[data-work-kind]").length).toBe(8)
    // A queue to put in order: a grip per row, each a sortable button.
    expect(container.querySelectorAll('[aria-roledescription="sortable"]').length).toBe(5)
    // Text from outside stays text.
    expect(container.querySelector("img[src=x]")).toBeNull()
    expect(warnings).toEqual([])
  })
})
