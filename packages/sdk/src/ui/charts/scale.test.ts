import { describe, expect, it } from "vitest"
import {
  allIntegers,
  arcPath,
  areaPath,
  bandScale,
  barPath,
  barSlots,
  donutArcs,
  estimateTextWidth,
  fitLabel,
  foldSlices,
  hasValues,
  labelShown,
  labelStride,
  linearScale,
  linePath,
  niceStep,
  niceTicks,
  runsOf,
  stackEnds,
  stackValues,
  stepDecimals,
  tickNumberFormat,
  tooltipPlacement,
  valueExtent,
} from "./scale.ts"

describe("niceStep", () => {
  it("steps by 1, 2 or 5 times a power of ten", () => {
    expect(niceStep(100, 5)).toBe(20)
    expect(niceStep(73, 5)).toBe(20)
    expect(niceStep(7, 5)).toBe(1)
    expect(niceStep(1, 4)).toBe(0.2)
    expect(niceStep(0.3, 5)).toBe(0.05)
    expect(niceStep(66, 3)).toBe(20)
    expect(niceStep(48_000, 5)).toBe(10_000)
  })

  it("never goes under 1 for whole values", () => {
    expect(niceStep(3, 5, true)).toBe(1)
    expect(niceStep(3, 5)).toBe(0.5)
    expect(niceStep(2, 5)).toBe(0.5)
    expect(niceStep(2, 5, true)).toBe(1)
  })

  it("falls back to 1 on a span it cannot cut", () => {
    expect(niceStep(0, 5)).toBe(1)
    expect(niceStep(-4, 5)).toBe(1)
    expect(niceStep(Number.NaN, 5)).toBe(1)
  })
})

describe("niceTicks", () => {
  it("rounds the ends out to whole steps", () => {
    expect(niceTicks(0, 73, 5)).toEqual({ min: 0, max: 80, step: 20, values: [0, 20, 40, 60, 80] })
  })

  it("covers negative values too", () => {
    const ticks = niceTicks(-12, 30, 5)
    expect(ticks.min).toBe(-20)
    expect(ticks.max).toBe(30)
    expect(ticks.values).toEqual([-20, -10, 0, 10, 20, 30])
  })

  it("opens a flat span upwards from zero", () => {
    expect(niceTicks(0, 0).values).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
    expect(niceTicks(0, 0, 5, true).values).toEqual([0, 1])
    expect(niceTicks(5, 5, 5, true).values).toEqual([0, 1, 2, 3, 4, 5])
    expect(niceTicks(-3, -3, 3, true).values).toEqual([-3, -2, -1, 0])
  })

  it("writes decimal steps without floating noise", () => {
    expect(niceTicks(0, 0.7, 7).values).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7])
  })

  it("keeps a top that is exactly a step", () => {
    expect(niceTicks(0, 40, 4).values).toEqual([0, 10, 20, 30, 40])
  })
})

describe("stepDecimals", () => {
  it("counts the decimals a step needs", () => {
    expect(stepDecimals(5)).toBe(0)
    expect(stepDecimals(1)).toBe(0)
    expect(stepDecimals(0.5)).toBe(1)
    expect(stepDecimals(0.1)).toBe(1)
    expect(stepDecimals(0.05)).toBe(2)
  })
})

describe("tickNumberFormat", () => {
  it("goes compact from ten thousand", () => {
    expect(tickNumberFormat(niceTicks(0, 48_000))).toEqual({
      notation: "compact",
      maximumFractionDigits: 1,
    })
  })

  it("keeps the decimals of the step under it", () => {
    expect(tickNumberFormat(niceTicks(0, 2))).toEqual({
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })
    expect(tickNumberFormat(niceTicks(0, 8_000))).toEqual({
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })
  })
})

describe("linearScale", () => {
  it("maps a domain onto a range, upside down too", () => {
    const y = linearScale([0, 100], [200, 0])
    expect(y(0)).toBe(200)
    expect(y(50)).toBe(100)
    expect(y(100)).toBe(0)
  })

  it("maps a flat domain to the range's start", () => {
    expect(linearScale([3, 3], [10, 20])(3)).toBe(10)
  })
})

describe("bandScale", () => {
  it("cuts a range into equal bands with air between them", () => {
    const band = bandScale(4, [0, 400], 0.25)
    expect(band.step).toBe(100)
    expect(band.bandwidth).toBe(75)
    expect(band.start(0)).toBe(12.5)
    expect(band.center(0)).toBe(50)
    expect(band.center(3)).toBe(350)
  })

  it("has no band without categories", () => {
    expect(bandScale(0, [0, 400]).step).toBe(0)
  })
})

describe("barSlots", () => {
  it("caps bars at 24 px and centres the group", () => {
    const slots = barSlots(100, 2)
    expect(slots.thickness).toBe(24)
    expect(slots.offsets).toEqual([25, 51])
  })

  it("shares a narrow band, a 2 px gap between bars", () => {
    const slots = barSlots(32, 3)
    expect(slots.thickness).toBeCloseTo(28 / 3)
    expect((slots.offsets[1] ?? 0) - (slots.offsets[0] ?? 0) - slots.thickness).toBeCloseTo(2)
  })

  it("draws no bar for no series", () => {
    expect(barSlots(40, 0)).toEqual({ thickness: 0, offsets: [] })
  })
})

describe("stackValues", () => {
  it("piles positive values up and negative ones down, skipping the empty", () => {
    expect(stackValues([3, null, 2, -1, 0, -4])).toEqual([
      { from: 0, to: 3 },
      null,
      { from: 3, to: 5 },
      { from: 0, to: -1 },
      null,
      { from: -1, to: -5 },
    ])
  })

  it("names the outermost segment on each side", () => {
    expect(stackEnds(stackValues([3, null, 2, -1, 0, -4]))).toEqual({ up: 2, down: 5 })
    expect(stackEnds(stackValues([null, null]))).toEqual({ up: null, down: null })
  })
})

describe("valueExtent", () => {
  const points = [{ values: [3, 5] }, { values: [null, -2] }, { values: [10, 1] }] as const

  it("reads every value side by side", () => {
    expect(valueExtent(points)).toEqual([-2, 10])
  })

  it("reads the stacks' ends when stacked", () => {
    expect(valueExtent(points, true)).toEqual([-2, 11])
  })

  it("is flat at zero without a value", () => {
    expect(valueExtent([{ values: [null] }])).toEqual([0, 0])
    expect(valueExtent([])).toEqual([0, 0])
  })

  it("tells whole values and empty charts", () => {
    expect(allIntegers(points)).toBe(true)
    expect(allIntegers([{ values: [1.5] }])).toBe(false)
    expect(hasValues(points)).toBe(true)
    expect(hasValues([{ values: [null, null] }])).toBe(false)
  })
})

describe("labels", () => {
  it("estimates a label's width from its glyphs", () => {
    expect(estimateTextWidth("abcde", 10)).toBe(30)
    expect(estimateTextWidth("née", 10)).toBe(18)
  })

  it("writes one label in as many as needed to leave a gap", () => {
    expect(labelStride(40, 30)).toBe(1)
    expect(labelStride(20, 30)).toBe(2)
    expect(labelStride(10, 30, 10)).toBe(4)
    expect(labelStride(0, 30)).toBe(1)
    expect([0, 1, 2, 3, 4].filter((index) => labelShown(index, 2))).toEqual([0, 2, 4])
  })

  it("cuts a label that does not fit, with an ellipsis", () => {
    expect(fitLabel("frontend", 100)).toBe("frontend")
    const cut = fitLabel("a-very-long-label-name", 60)
    expect(cut.endsWith("…")).toBe(true)
    expect(estimateTextWidth(cut)).toBeLessThanOrEqual(60)
  })
})

describe("paths", () => {
  it("breaks a line where a value is missing", () => {
    expect(linePath([[0, 10], [10, 20], null, [30, 5], [40, 6]])).toBe("M0,10L10,20M30,5L40,6")
    expect(runsOf([[0, 1], null, null, [2, 3]])).toEqual([[[0, 1]], [[2, 3]]])
  })

  it("closes an area down to its baseline, one shape per run", () => {
    expect(areaPath([[0, 10], [10, 20], null, [30, 5]], 50)).toBe("M0,50L0,10L10,20L10,50Z")
  })

  it("rounds a bar's value end and keeps its baseline square", () => {
    expect(barPath(10, 20, 20, 50, 4, "top")).toBe(
      "M10,70V24A4,4 0 0 1 14,20H26A4,4 0 0 1 30,24V70Z",
    )
    expect(barPath(0, 0, 10, 2, 4, "top")).toContain("A2,2")
    expect(barPath(0, 0, 10, 10, 4, null)).toBe("M0,0H10V10H0Z")
    expect(barPath(0, 0, 30, 10, 4, "right")).toBe("M0,0H26A4,4 0 0 1 30,4V6A4,4 0 0 1 26,10H0Z")
  })
})

describe("donutArcs", () => {
  it("goes round from twelve o'clock, skipping the empty", () => {
    const arcs = donutArcs([1, 0, 3, -2])
    expect(arcs.map((arc) => arc.index)).toEqual([0, 2])
    expect(arcs[0]?.start).toBe(0)
    expect(arcs[0]?.end).toBeCloseTo(Math.PI / 2)
    expect(arcs[1]?.end).toBeCloseTo(Math.PI * 2)
    expect(arcs.map((arc) => arc.share)).toEqual([0.25, 0.75])
  })

  it("has no slice without an amount", () => {
    expect(donutArcs([0, 0])).toEqual([])
  })

  it("draws a slice with its gaps, and a whole turn as a full ring", () => {
    const quarter = arcPath(50, 50, 40, 20, 0, Math.PI / 2, 2)
    expect(quarter.startsWith("M51,10")).toBe(true)
    expect(quarter).toContain("A40,40 0 0 1")
    expect(quarter).toContain("A20,20 0 0 0")
    const ring = arcPath(50, 50, 40, 20, 0, Math.PI * 2)
    expect(ring.match(/M/g)).toHaveLength(2)
    expect(arcPath(50, 50, 40, 20, 1, 1)).toBe("")
  })
})

describe("foldSlices", () => {
  const slices = [
    { label: "a", value: 1 },
    { label: "b", value: 9 },
    { label: "c", value: 4 },
    { label: "d", value: 2 },
  ]

  it("keeps up to the maximum as they are", () => {
    expect(foldSlices(slices, 4, "Other")).toBe(slices)
  })

  it("keeps the largest in their place and folds the rest last", () => {
    expect(foldSlices(slices, 3, "Other")).toEqual([
      { label: "b", value: 9 },
      { label: "c", value: 4 },
      { label: "Other", value: 3 },
    ])
  })
})

describe("tooltipPlacement", () => {
  const chart = { left: 100, top: 50, width: 400 }
  const viewport = { width: 1000, height: 600 }

  it("goes right of an anchor in the chart's left half, left of it in its right half", () => {
    expect(tooltipPlacement(100, 100, chart, viewport, 60)).toEqual({
      side: "right",
      offset: 212,
      top: 120,
    })
    expect(tooltipPlacement(300, 100, chart, viewport, 60)).toEqual({
      side: "left",
      offset: 612,
      top: 120,
    })
  })

  it("stays inside the viewport", () => {
    expect(tooltipPlacement(100, -200, chart, viewport, 60).top).toBe(8)
    expect(tooltipPlacement(100, 900, chart, viewport, 60).top).toBe(532)
  })
})
