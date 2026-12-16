// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { byText, cleanup, click, key, render, typeInto } from "../internal/testRender.tsx"
import { ACTION_ICONS, actionIconOf } from "./actionIcons.ts"
import { IconPicker } from "./IconPicker.tsx"

afterEach(cleanup)

const radios = () => [...document.querySelectorAll<HTMLElement>('[role="radio"]')]
const searchField = () => document.querySelector<HTMLInputElement>('input[type="search"]')

describe("IconPicker", () => {
  it("shows the chosen icon by its name, ▶ for none or one it does not know", async () => {
    const { container, rerender } = await render(
      <IconPicker value="git-branch" onChange={() => {}} />,
    )
    expect(container.querySelector("button")?.textContent).toBe("Branch")
    await rerender(<IconPicker value={null} onChange={() => {}} />)
    expect(container.querySelector("button")?.textContent).toBe("Play (default)")
    await rerender(<IconPicker value="not-an-icon" onChange={() => {}} />)
    expect(container.querySelector("button")?.textContent).toBe("Play (default)")
    expect(actionIconOf("not-an-icon")).toBe(actionIconOf(null))
  })

  it("picks an icon from the grid, by category, and ▶ as the default, `null`", async () => {
    const onChange = vi.fn()
    const { container } = await render(<IconPicker value="git-branch" onChange={onChange} />)
    await click(container.querySelector("button"))
    expect(radios()).toHaveLength(ACTION_ICONS.length)
    // One radio group per category, named by its heading.
    const groups = [...document.querySelectorAll<HTMLElement>('[role="radiogroup"]')]
    const names = groups.map(
      (group) => document.getElementById(group.getAttribute("aria-labelledby") ?? "")?.textContent,
    )
    expect(names.slice(0, 3)).toEqual(["Run", "Code and git", "Review and approval"])
    // The chosen one is checked and is the one the Tab key reaches.
    const chosen = byText(document, '[role="radio"]', "Branch")
    expect(chosen?.getAttribute("aria-checked")).toBe("true")
    expect(radios().filter((radio) => radio.tabIndex === 0)).toEqual([chosen])
    await click(byText(document, '[role="radio"]', "Rocket"))
    expect(onChange).toHaveBeenLastCalledWith("rocket")
    await click(container.querySelector("button"))
    await click(byText(document, '[role="radio"]', "Play"))
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it("moves through the grid with the arrows, row by row across categories", async () => {
    const { container } = await render(<IconPicker value={null} onChange={() => {}} />)
    await click(container.querySelector("button"))
    const all = radios()
    const run = ACTION_ICONS.filter((icon) => icon.category === "run").length
    all[0]?.focus()
    await key(all[0] ?? null, "ArrowRight")
    expect(document.activeElement).toBe(all[1])
    await key(all[1] ?? null, "ArrowDown")
    expect(document.activeElement).toBe(all[11])
    // Down from the last row of a category: the first row of the next, in the same column.
    const lastRowStart = Math.floor((run - 1) / 10) * 10
    all[lastRowStart]?.focus()
    await key(all[lastRowStart] ?? null, "ArrowDown")
    expect(document.activeElement).toBe(all[run])
    await key(all[run] ?? null, "End")
    expect(document.activeElement).toBe(all.at(-1))
    // Up from the first row goes back to the search field.
    all[3]?.focus()
    await key(all[3] ?? null, "ArrowUp")
    expect(document.activeElement).toBe(searchField())
  })

  it("searches by label, by other words and by name, and Enter picks the first found", async () => {
    const onChange = vi.fn()
    const { container } = await render(<IconPicker value={null} onChange={onChange} />)
    await click(container.querySelector("button"))
    await typeInto(searchField(), "deploy")
    expect(radios().map((radio) => radio.getAttribute("aria-label"))).toContain("Rocket")
    // Results are one group, without the categories' headings.
    expect(document.querySelectorAll('[role="radiogroup"]')).toHaveLength(1)
    await typeInto(searchField(), "rock")
    expect(radios()[0]?.getAttribute("aria-label")).toBe("Rocket")
    await key(searchField(), "Enter")
    expect(onChange).toHaveBeenLastCalledWith("rocket")
  })

  it("says when nothing matches", async () => {
    const { container } = await render(<IconPicker value={null} onChange={() => {}} />)
    await click(container.querySelector("button"))
    await typeInto(searchField(), "zzzzz")
    expect(radios()).toHaveLength(0)
    expect(document.body.textContent).toContain("No icon matches.")
  })
})
