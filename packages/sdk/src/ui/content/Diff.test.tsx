// @vitest-environment happy-dom
import { act } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, click, key, render } from "../internal/testRender.tsx"
import { Diff, type DiffRange } from "./Diff.tsx"
import { diffHunks } from "./diffHunks.ts"

afterEach(cleanup)

const BEFORE = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`).join("\n")
const AFTER = BEFORE.replace("line 3\n", "line three\n").replace("line 28\n", "line 28!\n")
const HUNKS = diffHunks(BEFORE, AFTER, { context: 12 })

/** The rows of the diff that stand for a line, by `side:line`. */
const rowsOf = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>("[data-line]")].map(
    (row) => `${row.getAttribute("data-side")}:${row.getAttribute("data-line")}`,
  )

const row = (container: HTMLElement, at: string) => {
  const [side, line] = at.split(":")
  return container.querySelector<HTMLElement>(`[data-side="${side}"][data-line="${line}"]`)
}

const plusOf = (container: HTMLElement, at: string) => {
  const [side, line] = at.split(":")
  return container.querySelector<HTMLElement>(
    `[data-comment-side="${side}"][data-comment-line="${line}"]`,
  )
}

describe("Diff", () => {
  it("draws nothing of the comments without onComment", async () => {
    const { container } = await render(<Diff hunks={HUNKS} />)
    expect(rowsOf(container)).toEqual([])
    expect(container.querySelector("[data-comment]")).toBeNull()
  })

  it("comments a line by the + of its gutter, a removed one on its old side", async () => {
    const said: Array<DiffRange> = []
    const { container } = await render(
      <Diff hunks={HUNKS} onComment={(range) => said.push(range)} />,
    )
    expect(rowsOf(container)).toContain("old:3")
    expect(rowsOf(container)).toContain("new:3")
    await click(plusOf(container, "new:3"))
    await click(plusOf(container, "old:3"))
    expect(said).toEqual([
      { side: "new", start: 3, end: 3 },
      { side: "old", start: 3, end: 3 },
    ])
  })

  it("selects with the keyboard, one focusable line at a time, and comments with c", async () => {
    const said: Array<DiffRange> = []
    const { container } = await render(
      <Diff hunks={HUNKS} onComment={(range) => said.push(range)} />,
    )
    // One line takes the focus: the first.
    const focusable = [...container.querySelectorAll("[data-line]")].filter(
      (element) => element.getAttribute("tabindex") === "0",
    )
    expect(focusable).toHaveLength(1)
    const first = row(container, "new:1")
    await key(first, "ArrowDown")
    await key(row(container, "new:2"), "ArrowDown", { shiftKey: true })
    await key(row(container, "new:3"), "ArrowDown", { shiftKey: true })
    await key(row(container, "new:4"), "c")
    expect(said).toEqual([{ side: "new", start: 2, end: 4 }])
    expect(row(container, "new:3")?.getAttribute("aria-selected")).toBe("true")
    expect(row(container, "new:5")?.getAttribute("aria-selected")).toBe("false")
  })

  it("asks to suggest a change of the focused lines with s", async () => {
    const said: Array<readonly [DiffRange, string | undefined]> = []
    const { container } = await render(
      <Diff hunks={HUNKS} onComment={(range, intent) => said.push([range, intent])} />,
    )
    await key(row(container, "new:1"), "ArrowDown")
    await key(row(container, "new:2"), "s")
    await key(row(container, "new:2"), "c")
    expect(said).toEqual([
      [{ side: "new", start: 2, end: 2 }, "suggest"],
      [{ side: "new", start: 2, end: 2 }, "comment"],
    ])
  })

  it("extends a selection with a Shift click, on one side", async () => {
    const said: Array<DiffRange> = []
    const { container } = await render(
      <Diff hunks={HUNKS} onComment={(range) => said.push(range)} />,
    )
    await click(row(container, "new:4"))
    const plus = plusOf(container, "new:6")
    await act(async () => {
      plus?.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }))
    })
    expect(said).toEqual([{ side: "new", start: 4, end: 6 }])
  })

  it("draws what goes under a line, and opens the fold that hides it", async () => {
    const below = new Map([["new:15", <p key="note">A note on line 15</p>]])
    const folded = await render(<Diff hunks={HUNKS} />)
    expect(folded.container.textContent).toContain("unchanged lines")
    const { container } = await render(<Diff hunks={HUNKS} below={below} />)
    expect(container.textContent).toContain("A note on line 15")
    // The fold that held line 15 is open: its lines are drawn.
    expect(container.textContent).toContain("line 15")
  })

  it("shows the first lines at most, up to the last note, then Show all", async () => {
    const many = diffHunks(BEFORE, BEFORE.replaceAll("line", "row"), { context: 0 })
    const short = await render(<Diff hunks={many} maxLines={10} fold={false} />)
    expect(short.container.textContent).toContain("10 of 60 lines shown")
    expect(short.container.textContent).not.toContain("row 6")
    const below = new Map([["new:20", <p key="note">Note on 20</p>]])
    const { container } = await render(
      <Diff hunks={many} maxLines={10} fold={false} below={below} />,
    )
    expect(container.textContent).toContain("Note on 20")
    expect(container.textContent).toContain("50 of 60 lines shown")
    await click(
      [...container.querySelectorAll("button")].find((one) => one.textContent === "Show all") ??
        null,
    )
    expect(container.textContent).not.toContain("lines shown")
    expect(container.textContent).toContain("row 30")
  })
})
