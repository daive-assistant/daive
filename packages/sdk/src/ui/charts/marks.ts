/**
 * How a series looks: its colour (the `chart-1` to `chart-6` tokens of `theme.css`), its marker
 * shape and its dash. Colour is never alone: the shape and the dash follow the series into the
 * legend, the tooltip and the line, so that series stay apart in grey, in print and for a reader
 * who does not tell the hues apart. Pure: class names and path data, no React.
 */

/** The colours of the palette, in their fixed order (validated together, both themes). */
export const CHART_COLORS = 6

/** A marker that tells a series by its form. */
export type MarkerShape = "circle" | "square" | "diamond" | "triangle" | "triangleDown" | "plus"

const SHAPES: ReadonlyArray<MarkerShape> = [
  "circle",
  "square",
  "diamond",
  "triangle",
  "triangleDown",
  "plus",
]

/**
 * The dash of each series' line, in user units of a 2 px line with round caps (a cap adds 1 px on
 * each side of a dash): solid, dashed, dotted, dash-dot, short dashes, long-short.
 */
const DASHES: ReadonlyArray<string> = ["", "7 5", "0.01 4", "12 4 0.01 4", "3 4", "16 4 6 4"]

/** Utilities spelled out, so that Tailwind finds them in this file. */
const FILLS = [
  "fill-chart-1",
  "fill-chart-2",
  "fill-chart-3",
  "fill-chart-4",
  "fill-chart-5",
  "fill-chart-6",
] as const
const STROKES = [
  "stroke-chart-1",
  "stroke-chart-2",
  "stroke-chart-3",
  "stroke-chart-4",
  "stroke-chart-5",
  "stroke-chart-6",
] as const

/** Everything that draws one series. */
export interface SeriesStyle {
  /** The fill utility of its colour (`fill-chart-1`). */
  readonly fill: string
  /** The stroke utility of its colour (`stroke-chart-1`). */
  readonly stroke: string
  readonly shape: MarkerShape
  /** `stroke-dasharray` of its line; empty for a solid one. */
  readonly dash: string
}

/**
 * The look of the series at `index`. Six colours in a fixed order, never generated; a seventh
 * series takes the first colour again with another shape and dash, so that no two series of
 * twelve look the same.
 */
export const chartSeriesStyle = (index: number): SeriesStyle => {
  const i = Math.max(0, Math.floor(index))
  const color = i % CHART_COLORS
  const turn = Math.floor(i / CHART_COLORS)
  const form = (color + turn * 3) % SHAPES.length
  return {
    fill: FILLS[color] as string,
    stroke: STROKES[color] as string,
    shape: SHAPES[form] as MarkerShape,
    dash: DASHES[form] as string,
  }
}

const px = (n: number): number => Math.round(n * 100) / 100

/**
 * The path of a marker of `shape` centred on `(cx, cy)`, about `size` across. The shapes are sized
 * to look as heavy as one another, not to share a bounding box.
 */
export const markerPath = (shape: MarkerShape, cx: number, cy: number, size: number): string => {
  const h = size / 2
  const poly = (points: ReadonlyArray<readonly [number, number]>) =>
    `${points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${px(cx + x)},${px(cy + y)}`).join("")}Z`
  switch (shape) {
    case "circle":
      return `M${px(cx - h)},${px(cy)}A${px(h)},${px(h)} 0 1 0 ${px(cx + h)},${px(cy)}A${px(h)},${px(h)} 0 1 0 ${px(cx - h)},${px(cy)}Z`
    case "square": {
      const s = h * 0.88
      return poly([
        [-s, -s],
        [s, -s],
        [s, s],
        [-s, s],
      ])
    }
    case "diamond": {
      const d = h * 1.25
      return poly([
        [0, -d],
        [d, 0],
        [0, d],
        [-d, 0],
      ])
    }
    case "triangle": {
      const t = h * 1.2
      return poly([
        [0, -t],
        [t, t * 0.8],
        [-t, t * 0.8],
      ])
    }
    case "triangleDown": {
      const t = h * 1.2
      return poly([
        [-t, -t * 0.8],
        [t, -t * 0.8],
        [0, t],
      ])
    }
    case "plus": {
      const o = h * 1.1
      const i = o / 3
      return poly([
        [-i, -o],
        [i, -o],
        [i, -i],
        [o, -i],
        [o, i],
        [i, i],
        [i, o],
        [-i, o],
        [-i, i],
        [-o, i],
        [-o, -i],
        [-i, -i],
      ])
    }
  }
}
