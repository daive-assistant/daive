import { describe, expect, it } from "vitest"
import { controlledPane, fittedSizes, initialSizes, type PaneRule, resizePane } from "./split.ts"

const PANES: ReadonlyArray<PaneRule> = [
  { id: "list", min: 240, max: 480, default: 320 },
  { id: "detail", min: 400, default: "fill" },
]

describe("split", () => {
  it("resizes the fixed pane of the two a handle separates", () => {
    expect(controlledPane(PANES, 0)).toBe(0)
    expect(
      controlledPane(
        [
          { id: "a", min: 0, default: "fill" },
          { id: "b", min: 0, default: 200 },
        ],
        0,
      ),
    ).toBe(1)
    expect(controlledPane(PANES, 1)).toBeNull()
  })

  it("starts from the stored sizes, clamped, or the defaults", () => {
    expect(initialSizes(PANES, null)).toEqual({ list: 320 })
    expect(initialSizes(PANES, { list: 900 })).toEqual({ list: 480 })
  })

  it("keeps a pane within its bounds and the filling pane at its minimum", () => {
    const sizes = { list: 320 }
    expect(resizePane({ panes: PANES, sizes, handle: 0, delta: 40, container: 1200 })).toEqual({
      list: 360,
    })
    expect(resizePane({ panes: PANES, sizes, handle: 0, delta: -500, container: 1200 })).toEqual({
      list: 240,
    })
    expect(resizePane({ panes: PANES, sizes, handle: 0, delta: 400, container: 1200 })).toEqual({
      list: 480,
    })
    expect(resizePane({ panes: PANES, sizes, handle: 0, delta: 400, container: 800 })).toEqual({
      list: 400,
    })
  })

  it("holds a fixed pane to what the filling pane leaves, without touching what is kept", () => {
    const sizes = { list: 480 }
    expect(fittedSizes(PANES, sizes, {}, 1200)).toEqual({ list: 480 })
    expect(fittedSizes(PANES, sizes, {}, 800)).toEqual({ list: 400 })
    // Never under its own minimum, even when the container is smaller than both minimums.
    expect(fittedSizes(PANES, sizes, {}, 500)).toEqual({ list: 240 })
    // Before it is measured: as kept.
    expect(fittedSizes(PANES, sizes, {}, null)).toEqual({ list: 480 })
  })

  it("keeps a held pane at its size and fits the others around it", () => {
    const panes: ReadonlyArray<PaneRule> = [
      { id: "main", min: 400, default: "fill" },
      { id: "a", min: 100, default: 300 },
      { id: "b", min: 100, default: 300 },
    ]
    expect(fittedSizes(panes, { a: 300, b: 300 }, { b: 0 }, 600)).toEqual({ a: 200, b: 0 })
    expect(fittedSizes(panes, { a: 300, b: 300 }, {}, 800)).toEqual({ a: 300, b: 100 })
  })
})
