/**
 * Where the parts of a bar or line chart go in its box, pure: the plot's rectangle, the value
 * axis and its tick labels, the bands of the categories and the labels written along them.
 */
import {
  type Band,
  bandScale,
  clamp,
  estimateTextWidth,
  fitLabel,
  type Interval,
  labelShown,
  labelStride,
  linearScale,
  niceTicks,
  type Ticks,
} from "./scale.ts"

/** A rectangle in pixels. */
export interface Rect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export interface CartesianInput {
  readonly width: number
  readonly height: number
  /** The categories, in order (the x of each point). */
  readonly labels: ReadonlyArray<string>
  /** The values the axis must show (`valueExtent`); zero is always added. */
  readonly extent: Interval
  /** Whole values only: the axis steps by whole numbers. */
  readonly integer: boolean
  /** Categories down the left side and values along the bottom. */
  readonly horizontal: boolean
  /** The air between bands, as a share of a step: some for bars, none for lines. */
  readonly padding: number
  /** The tick labels, written as the chart writes them. */
  readonly formatTicks: (ticks: Ticks) => ReadonlyArray<string>
  /** The widest label written at a bar's tip, room kept for it after the plot (horizontal). */
  readonly endLabelWidth?: number | undefined
}

export interface CartesianLayout {
  readonly plot: Rect
  readonly ticks: Ticks
  readonly tickLabels: ReadonlyArray<string>
  /** The bands of the categories, along x (vertical chart) or y (horizontal chart). */
  readonly band: Band
  /** A value to its pixel along the value axis. */
  readonly value: (value: number) => number
  /** The pixel of zero, the baseline bars grow from. */
  readonly zero: number
  /** The label written for each category, fitted; `null` where it is left out to avoid overlap. */
  readonly categoryLabels: ReadonlyArray<string | null>
}

/** The type of the axes, in px. */
const FONT = 11
/** Room under the plot for the bottom axis' labels. */
const AXIS_BOTTOM = 22
/** Between a label and the plot. */
const LABEL_GAP = 8
/** A category label is never wider than this, along the bottom. */
const MAX_BOTTOM_LABEL = 120

const widest = (labels: ReadonlyArray<string>): number =>
  labels.reduce((max, label) => Math.max(max, estimateTextWidth(label, FONT)), 0)

/** The layout of a bar or line chart in a box of `width` by `height`. */
export const cartesianLayout = (input: CartesianInput): CartesianLayout => {
  const { width, height, labels, extent, integer, horizontal, padding, formatTicks } = input
  const low = Math.min(0, extent[0])
  const high = Math.max(0, extent[1])
  if (!horizontal) {
    const top = 8
    const right = 8
    const plotHeight = Math.max(1, height - top - AXIS_BOTTOM)
    const ticks = niceTicks(low, high, clamp(Math.floor(plotHeight / 32), 2, 6), integer)
    const tickLabels = formatTicks(ticks)
    const left = Math.max(16, widest(tickLabels) + LABEL_GAP)
    const plotWidth = Math.max(1, width - left - right)
    const band = bandScale(labels.length, [left, left + plotWidth], padding)
    const fitted = labels.map((label) => fitLabel(label, MAX_BOTTOM_LABEL, FONT))
    const stride = labelStride(band.step, widest(fitted), LABEL_GAP)
    const value = linearScale([ticks.min, ticks.max], [top + plotHeight, top])
    return {
      plot: { left, top, width: plotWidth, height: plotHeight },
      ticks,
      tickLabels,
      band,
      value,
      zero: value(clamp(0, ticks.min, ticks.max)),
      categoryLabels: fitted.map((label, index) => (labelShown(index, stride) ? label : null)),
    }
  }
  const top = 4
  const fitted = labels.map((label) =>
    fitLabel(label, Math.max(40, Math.min(160, width * 0.35)), FONT),
  )
  const left = widest(fitted) + LABEL_GAP + 2
  const roughWidth = Math.max(1, width - left - LABEL_GAP)
  const ticks = niceTicks(low, high, clamp(Math.floor(roughWidth / 80), 2, 6), integer)
  const tickLabels = formatTicks(ticks)
  const lastTick = estimateTextWidth(tickLabels[tickLabels.length - 1] ?? "", FONT)
  const right = Math.max(8, lastTick / 2 + 2, (input.endLabelWidth ?? 0) + LABEL_GAP)
  const plotWidth = Math.max(1, width - left - right)
  const plotHeight = Math.max(1, height - top - AXIS_BOTTOM)
  const band = bandScale(labels.length, [top, top + plotHeight], padding)
  const stride = labelStride(band.step, FONT + 3, 2)
  const value = linearScale([ticks.min, ticks.max], [left, left + plotWidth])
  return {
    plot: { left, top, width: plotWidth, height: plotHeight },
    ticks,
    tickLabels,
    band,
    value,
    zero: value(clamp(0, ticks.min, ticks.max)),
    categoryLabels: fitted.map((label, index) => (labelShown(index, stride) ? label : null)),
  }
}
