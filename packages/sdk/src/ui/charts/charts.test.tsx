// @vitest-environment happy-dom
import { act } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, key, render } from "../internal/testRender.tsx"
import { BarChart } from "./BarChart.tsx"
import { DonutChart } from "./DonutChart.tsx"
import { LineChart } from "./LineChart.tsx"

afterEach(cleanup)

const series = [
  { key: "opened", label: "Opened" },
  { key: "merged", label: "Merged" },
]
const points = [
  { x: "Nov 2", values: [12, 9] },
  { x: "Nov 9", values: [7, null] },
  { x: "Nov 16", values: [15, 11] },
]

const hover = async (element: Element | null | undefined) => {
  if (element === null || element === undefined) throw new Error("Nothing to hover")
  await act(async () => {
    element.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }))
    element.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }))
  })
}

describe("BarChart", () => {
  it("draws an image named for screen readers, a legend and one bar per value", async () => {
    const { container } = await render(
      <BarChart points={points} series={series} ariaLabel="Merge requests per week" />,
      "en",
    )
    const svg = container.querySelector("svg[role=img]")
    expect(svg?.getAttribute("aria-label")).toBe("Merge requests per week")
    expect(container.querySelector("ul")?.textContent).toBe("OpenedMerged")
    expect(container.querySelectorAll("svg[role=img] path.fill-chart-1")).toHaveLength(3)
    expect(container.querySelectorAll("svg[role=img] path.fill-chart-2")).toHaveLength(2)
  })

  it("names every category's values on a focusable target, the missing one too", async () => {
    const { container } = await render(
      <BarChart points={points} series={series} ariaLabel="Merge requests per week" />,
      "en",
    )
    const targets = [...container.querySelectorAll("button")]
    expect(targets.map((target) => target.getAttribute("aria-label"))).toEqual([
      "Nov 2, Opened: 12 and Merged: 9",
      "Nov 9, Opened: 7 and Merged: no value",
      "Nov 16, Opened: 15 and Merged: 11",
    ])
    expect(targets.map((target) => target.tabIndex)).toEqual([0, -1, -1])
  })

  it("moves from one category to the next with the arrows, and shows its tooltip", async () => {
    const { container } = await render(
      <BarChart points={points} series={series} ariaLabel="Merge requests per week" />,
      "en",
    )
    const targets = [...container.querySelectorAll("button")]
    await act(async () => targets[0]?.focus())
    await key(targets[0] ?? null, "ArrowRight")
    expect(document.activeElement).toBe(targets[1])
    expect(targets[1]?.tabIndex).toBe(0)
    const tooltip = document.querySelector("[aria-hidden].bg-overlay")
    expect(tooltip?.textContent).toContain("Nov 9")
    expect(tooltip?.textContent).toContain("no value")
    await key(targets[1] ?? null, "End")
    expect(document.activeElement).toBe(targets[2])
  })

  it("adds the total of a stack to its tooltip", async () => {
    const { container } = await render(
      <BarChart stacked points={points} series={series} ariaLabel="Merge requests per week" />,
      "en",
    )
    const targets = [...container.querySelectorAll("button")]
    expect(targets[0]?.getAttribute("aria-label")).toBe(
      "Nov 2, Opened: 12, Merged: 9, and Total: 21",
    )
    await hover(targets[0])
    expect(document.querySelector(".bg-overlay")?.textContent).toContain("21")
  })

  it("writes each value at its bar's tip, across, with one series", async () => {
    const { container } = await render(
      <BarChart
        horizontal
        points={[
          { x: "bug", values: [1200] },
          { x: "docs", values: [4] },
        ]}
        series={[{ key: "issues", label: "Issues" }]}
        ariaLabel="Issues by label"
      />,
      "en",
    )
    const texts = [...container.querySelectorAll("text")].map((text) => text.textContent)
    expect(texts).toContain("1,200")
    expect(texts).toContain("bug")
    // One series: no legend.
    expect(container.querySelector("ul")).toBeNull()
  })

  it("says when it has nothing to draw, without points or without a value", async () => {
    const { container } = await render(
      <BarChart points={[]} series={series} ariaLabel="Merge requests per week" />,
      "en",
    )
    expect(container.textContent).toContain("No data to show.")
    expect(container.querySelector("svg[role=img]")).toBeNull()
    await cleanup()
    const missing = await render(
      <BarChart points={[{ x: "a", values: [null, null] }]} series={series} ariaLabel="MRs" />,
      "en",
    )
    expect(missing.container.textContent).toContain("No data to show.")
  })
})

describe("LineChart", () => {
  it("draws a dashed line per series beyond the first, broken where a value is missing", async () => {
    const { container } = await render(
      <LineChart area points={points} series={series} ariaLabel="Merge requests per week" />,
      "en",
    )
    const lines = [...container.querySelectorAll("svg[role=img] path[fill=none]")].filter((path) =>
      path.getAttribute("class")?.includes("stroke-chart"),
    )
    expect(lines).toHaveLength(2)
    expect(lines[0]?.getAttribute("stroke-dasharray")).toBeNull()
    expect(lines[1]?.getAttribute("stroke-dasharray")).not.toBeNull()
    expect(lines[1]?.getAttribute("d")?.match(/M/g)).toHaveLength(2)
    expect(container.querySelectorAll("path[fill-opacity]")).toHaveLength(2)
  })

  it("draws the crosshair and reads every series where the pointer is", async () => {
    const { container } = await render(
      <LineChart points={points} series={series} ariaLabel="Merge requests per week" />,
      "en",
    )
    await hover(container.querySelectorAll("button")[2])
    expect(container.querySelector("line.stroke-strong")).not.toBeNull()
    const tooltip = document.querySelector(".bg-overlay")
    expect(tooltip?.textContent).toContain("Nov 16")
    expect(tooltip?.textContent).toContain("15")
    expect(tooltip?.textContent).toContain("Merged")
  })

  it("renders without a React warning", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    await render(<LineChart points={points} series={series} ariaLabel="MRs" height={200} />)
    expect(errors.mock.calls).toEqual([])
    errors.mockRestore()
  })
})

describe("DonutChart", () => {
  it("draws a slice per amount, the total in its hole, every part named in the legend", async () => {
    const { container } = await render(
      <DonutChart
        slices={[
          { label: "bug", value: 30 },
          { label: "docs", value: 10 },
          { label: "empty", value: 0 },
        ]}
        ariaLabel="Issues by label"
      />,
      "en",
    )
    expect(container.querySelector("svg[role=img]")?.getAttribute("aria-label")).toBe(
      "Issues by label",
    )
    expect(container.querySelectorAll("svg[role=img] > path")).toHaveLength(2)
    expect(container.querySelector("svg[role=img]")?.textContent).toContain("40")
    const legend = [...container.querySelectorAll("li")].map((item) => item.textContent)
    expect(legend).toEqual(["bug3075%", "docs1025%", "empty00%"])
  })

  it("folds what is past six colours into one last slice", async () => {
    const slices = Array.from({ length: 8 }, (_, i) => ({ label: `p${i}`, value: 8 - i }))
    const { container } = await render(<DonutChart slices={slices} ariaLabel="Parts" />, "en")
    const legend = [...container.querySelectorAll("li")].map((item) => item.textContent ?? "")
    expect(legend).toHaveLength(6)
    expect(legend[5]?.startsWith("Other6")).toBe(true)
  })

  it("says when it has nothing to draw", async () => {
    const { container } = await render(<DonutChart slices={[]} ariaLabel="Parts" />, "en")
    expect(container.textContent).toContain("No data to show.")
  })
})
