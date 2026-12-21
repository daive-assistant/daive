// @vitest-environment happy-dom
/**
 * Every component, rendered once: the gallery holds them all, in their variants and states.
 * A crash, a missing message or a React warning fails here.
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { CatalogRegistry } from "../src/i18n/index.ts"
import { I18nProvider } from "../src/i18n/react.tsx"
import { byText, cleanup, click, render } from "../src/ui/internal/testRender.tsx"
import { galleryCatalogs } from "./catalogs.ts"
import { Gallery } from "./Gallery.tsx"

/** Every word the gallery shows; one missing warns, and fails below. */
const warnings: Array<string> = []
const registry = new CatalogRegistry({ warn: (message) => warnings.push(message) })
for (const catalog of galleryCatalogs) registry.register(catalog)

afterEach(async () => {
  await cleanup()
  delete document.documentElement.dataset.theme
})

/** The segment `label` of the switch named `name`, pressed. */
const pick = async (root: ParentNode, name: string, label: string): Promise<void> => {
  const group = root.querySelector(`[aria-label="${name}"]`)
  if (group === null) throw new Error(`No switch ${name}`)
  await click(byText(group, "button", label))
}

const renderGallery = () =>
  render(
    <I18nProvider language="en" registry={registry}>
      <Gallery />
    </I18nProvider>,
  )

describe("Gallery", () => {
  it("renders every component, without a React warning", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const { container } = await renderGallery()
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
    // Eight rows of work, the first two levels of the sample tree (4 rows) on its own and in four
    // tiles (the one being read and the unknown one draw no tree, the asking one its request).
    expect(container.querySelectorAll("[data-work-kind]").length).toBe(8 + 5 * 4)
    const tree = container.querySelector('[role="tree"]')
    expect(tree?.querySelectorAll('[role="treeitem"][aria-level="2"]').length).toBe(3)
    expect(tree?.querySelector('[role="treeitem"][aria-level="3"]')).toBeNull()
    // A run in a tile: an article named by its title, its request said as a status.
    expect(container.querySelectorAll("article[aria-labelledby]").length).toBe(7)
    expect(container.textContent).toContain("This run is no longer known.")
    expect(container.textContent).toContain("Approve the plan of Release the web?")
    // A queue to put in order: a grip per row, each a sortable button.
    expect(container.querySelectorAll('[aria-roledescription="sortable"]').length).toBe(5)
    // A workflow on the canvas: a frame per block, the inner one drawn on the outer one, and the
    // marks of its cards in words.
    const blocks = container.querySelector(
      '[aria-label="A workflow: blocks, insert points and marks"]',
    )
    expect(
      [...(blocks?.querySelectorAll("[data-flow-frame]") ?? [])].map((frame) => frame.textContent),
    ).toEqual(["For each finding", "Repeat until green, up to 3 times"])
    expect(blocks?.querySelector('[data-id="review"]')?.getAttribute("aria-label")).toBe(
      "Review the merge request, Kept",
    )
    expect(blocks?.textContent).toContain("Will run · the agent changed")
    // Text from outside stays text.
    expect(container.querySelector("img[src=x]")).toBeNull()
    expect(warnings).toEqual([])
  })

  it("draws the shared pieces narrow, dark and with 200 of each list, without a warning", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const { container } = await renderGallery()
    await pick(container, "Width", "360 px")
    await pick(container, "Theme", "Dark")
    await pick(container, "Quantity", "200")
    expect(errors.mock.calls).toEqual([])
    errors.mockRestore()
    expect(document.documentElement.dataset.theme).toBe("dark")
    expect(container.textContent).not.toMatch(/\bcomponents\.[a-z]/)
    // 200 rows of work; the tree's root and its 25 children (3 steps, 22 more releases); 200
    // tiles, of which 99 draw their tree, plus the short one: 4 rows each.
    expect(container.querySelectorAll("[data-work-kind]").length).toBe(200 + 26 + 100 * 4)
    const tree = container.querySelector('[role="tree"]')
    expect(tree?.querySelectorAll('[role="treeitem"][aria-level="2"]').length).toBe(25)
    expect(container.querySelectorAll("article[aria-labelledby]").length).toBe(201)
    expect(container.querySelectorAll('[aria-roledescription="sortable"]').length).toBe(200)
    expect(warnings).toEqual([])
  })

  it("draws each list of the shared pieces empty", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const { container } = await renderGallery()
    await pick(container, "Quantity", "None")
    expect(errors.mock.calls).toEqual([])
    errors.mockRestore()
    const text = container.textContent ?? ""
    for (const empty of [
      "No work to show.",
      "Nothing runs here.",
      "No run to show.",
      "Nothing is up next.",
    ]) {
      expect(text).toContain(empty)
    }
    expect(container.querySelectorAll("[data-work-kind]").length).toBe(0)
    expect(container.querySelector('[role="tree"]')).toBeNull()
    expect(container.querySelectorAll("article[aria-labelledby]").length).toBe(0)
    expect(container.querySelectorAll('[aria-roledescription="sortable"]').length).toBe(0)
    expect(warnings).toEqual([])
  })
})
