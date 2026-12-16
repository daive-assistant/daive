import { describe, expect, it } from "vitest"
import { cartesianLayout } from "./layout.ts"
import { chartSeriesStyle, markerPath } from "./marks.ts"
import type { Ticks } from "./scale.ts"

const formatTicks = (ticks: Ticks) => ticks.values.map(String)

describe("cartesianLayout", () => {
  it("puts the value axis left, the categories along the bottom, zero at the baseline", () => {
    const layout = cartesianLayout({
      width: 400,
      height: 200,
      labels: ["a", "b", "c", "d"],
      extent: [0, 73],
      integer: true,
      horizontal: false,
      padding: 0.25,
      formatTicks,
    })
    expect(layout.ticks.values[0]).toBe(0)
    expect(layout.ticks.max).toBeGreaterThanOrEqual(73)
    expect(layout.plot.left).toBeGreaterThan(0)
    expect(layout.plot.left + layout.plot.width).toBeLessThanOrEqual(400)
    expect(layout.plot.top + layout.plot.height).toBeLessThan(200)
    expect(layout.zero).toBe(layout.plot.top + layout.plot.height)
    expect(layout.value(layout.ticks.max)).toBe(layout.plot.top)
    expect(layout.categoryLabels).toEqual(["a", "b", "c", "d"])
  })

  it("leaves labels out rather than let them overlap", () => {
    const labels = Array.from({ length: 52 }, (_, i) => `Week ${i + 1}`)
    const layout = cartesianLayout({
      width: 320,
      height: 160,
      labels,
      extent: [0, 10],
      integer: true,
      horizontal: false,
      padding: 0,
      formatTicks,
    })
    const shown = layout.categoryLabels.filter((label) => label !== null)
    expect(shown.length).toBeGreaterThan(1)
    expect(shown.length).toBeLessThan(labels.length)
    expect(layout.categoryLabels[0]).toBe("Week 1")
  })

  it("puts the categories down the left side when horizontal, room kept for the tips", () => {
    const layout = cartesianLayout({
      width: 400,
      height: 200,
      labels: ["bug", "a-label-far-too-long-to-be-written-whole-here", "docs"],
      extent: [0, 40],
      integer: true,
      horizontal: true,
      padding: 0.25,
      formatTicks,
      endLabelWidth: 30,
    })
    expect(layout.plot.left).toBeLessThanOrEqual(400 * 0.35 + 12)
    expect(400 - (layout.plot.left + layout.plot.width)).toBeGreaterThanOrEqual(38)
    expect(layout.zero).toBe(layout.plot.left)
    expect(layout.categoryLabels[1]?.endsWith("…")).toBe(true)
    expect(layout.band.center(0)).toBeLessThan(layout.band.center(2))
  })

  it("keeps zero inside an axis of negative values", () => {
    const layout = cartesianLayout({
      width: 400,
      height: 200,
      labels: ["a", "b"],
      extent: [-30, -5],
      integer: true,
      horizontal: false,
      padding: 0.25,
      formatTicks,
    })
    expect(layout.ticks.max).toBe(0)
    expect(layout.zero).toBe(layout.plot.top)
  })
})

describe("chartSeriesStyle", () => {
  it("gives each of six series its own colour, shape and dash", () => {
    const styles = Array.from({ length: 6 }, (_, i) => chartSeriesStyle(i))
    expect(new Set(styles.map((style) => style.fill)).size).toBe(6)
    expect(new Set(styles.map((style) => style.shape)).size).toBe(6)
    expect(new Set(styles.map((style) => style.dash)).size).toBe(6)
    expect(styles[0]).toEqual({
      fill: "fill-chart-1",
      stroke: "stroke-chart-1",
      shape: "circle",
      dash: "",
    })
  })

  it("never draws two of twelve series the same way", () => {
    const looks = Array.from({ length: 12 }, (_, i) => {
      const style = chartSeriesStyle(i)
      return `${style.fill} ${style.shape}`
    })
    expect(new Set(looks).size).toBe(12)
  })

  it("draws every marker shape as a closed path", () => {
    for (const shape of [
      "circle",
      "square",
      "diamond",
      "triangle",
      "triangleDown",
      "plus",
    ] as const)
      expect(markerPath(shape, 10, 10, 8)).toMatch(/^M.*Z$/)
  })
})
