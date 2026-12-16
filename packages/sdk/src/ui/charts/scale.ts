/**
 * The arithmetic of the charts, pure: scales, nice ticks, stacks, bar slots, arcs, the paths they
 * draw and the thinning of labels. No React, no DOM: the components measure, this computes.
 */

/** Two numbers, from the first to the second: a domain or a range in pixels. */
export type Interval = readonly [number, number]

/** An x and a y in pixels. */
export type PlotPoint = readonly [number, number]

/** Rounds a coordinate to the hundredth: a path stays short and the same from run to run. */
const px = (n: number): number => Math.round(n * 100) / 100

/** Decimals a step needs to be written exactly: 0 for 5, 1 for 0.2, 2 for 0.05. */
export const stepDecimals = (step: number): number =>
  step > 0 && step < 1 ? Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)) : 0

/**
 * A nice step for a span cut in about `count` parts: 1, 2 or 5 times a power of ten, the nearest
 * to the exact step (on a log scale), so that an axis does not run far past its data. With
 * `integer`, never under 1 (no half merge request).
 */
export const niceStep = (span: number, count: number, integer = false): number => {
  if (!(span > 0) || !(count > 0) || !Number.isFinite(span)) return 1
  const raw = span / count
  const power = 10 ** Math.floor(Math.log10(raw))
  const ratio = raw / power
  const nice =
    ratio >= Math.SQRT2 * 5 ? 10 : ratio >= Math.sqrt(10) ? 5 : ratio >= Math.SQRT2 ? 2 : 1
  const step = nice * power
  return integer ? Math.max(1, step) : step
}

/** The ticks of a value axis: its rounded ends, its step and every value between. */
export interface Ticks {
  readonly min: number
  readonly max: number
  readonly step: number
  readonly values: ReadonlyArray<number>
}

/**
 * Nice ticks covering `[low, high]` in about `count` steps. A flat span opens upwards from zero
 * (`[0, 0]` reads `[0, 1]`); the ends are rounded out to a whole step.
 */
export const niceTicks = (low: number, high: number, count = 5, integer = false): Ticks => {
  let lo = Number.isFinite(low) ? Math.min(low, high) : 0
  let hi = Number.isFinite(high) ? Math.max(low, high) : 0
  if (lo === hi) {
    if (lo === 0) hi = 1
    else if (lo > 0) lo = 0
    else hi = 0
  }
  const step = niceStep(hi - lo, Math.max(1, count), integer)
  const decimals = stepDecimals(step)
  const fix = (n: number) => Number(n.toFixed(decimals))
  const min = fix(Math.floor(lo / step + 1e-9) * step)
  let max = fix(Math.ceil(hi / step - 1e-9) * step)
  if (max <= min) max = fix(min + step)
  const values: Array<number> = []
  const steps = Math.round((max - min) / step)
  for (let i = 0; i <= steps; i++) values.push(fix(min + i * step))
  return { min, max, step, values }
}

/** A linear scale: a value of `domain` to its pixel in `range`. A flat domain maps to its start. */
export const linearScale =
  (domain: Interval, range: Interval) =>
  (value: number): number => {
    const [d0, d1] = domain
    const [r0, r1] = range
    if (d0 === d1) return r0
    return r0 + ((value - d0) / (d1 - d0)) * (r1 - r0)
  }

/** Equal bands along a range, one per category, with air between them. */
export interface Band {
  /** From one band's start to the next one's. */
  readonly step: number
  /** The width of a band, the air taken out. */
  readonly bandwidth: number
  readonly start: (index: number) => number
  readonly center: (index: number) => number
}

/** `count` bands along `range`; `padding` is the share of each step left as air (0 to 1). */
export const bandScale = (count: number, range: Interval, padding = 0.2): Band => {
  const [r0, r1] = range
  const step = count > 0 ? (r1 - r0) / count : 0
  const bandwidth = step * (1 - Math.min(1, Math.max(0, padding)))
  return {
    step,
    bandwidth,
    start: (index) => r0 + index * step + (step - bandwidth) / 2,
    center: (index) => r0 + (index + 0.5) * step,
  }
}

/** Where `count` bars side by side sit in a band: one thickness, an offset each from its start. */
export interface BarSlots {
  readonly thickness: number
  readonly offsets: ReadonlyArray<number>
}

/**
 * Bars side by side in a band: each at most `max` thick (a bar never fills its slot), a `gap` of
 * surface between neighbours, the group centred in the band.
 */
export const barSlots = (bandwidth: number, count: number, max = 24, gap = 2): BarSlots => {
  if (count <= 0) return { thickness: 0, offsets: [] }
  const free = Math.max(0, bandwidth - gap * (count - 1))
  const thickness = Math.max(1, Math.min(max, free / count))
  const group = thickness * count + gap * (count - 1)
  const first = (bandwidth - group) / 2
  return {
    thickness,
    offsets: Array.from({ length: count }, (_, k) => first + k * (thickness + gap)),
  }
}

/** One series' part of a stacked bar: from where it starts to where it ends, in values. */
export interface Segment {
  readonly from: number
  readonly to: number
}

/**
 * The segments of one stacked bar, in the order of the series: positive values pile up from zero,
 * negative ones down from it. No value, or zero, draws no segment (`null`).
 */
export const stackValues = (
  values: ReadonlyArray<number | null>,
): ReadonlyArray<Segment | null> => {
  let up = 0
  let down = 0
  return values.map((value) => {
    if (value === null || !Number.isFinite(value) || value === 0) return null
    if (value > 0) {
      const segment = { from: up, to: up + value }
      up += value
      return segment
    }
    const segment = { from: down, to: down + value }
    down += value
    return segment
  })
}

/** The index of the outermost segment on each side of a stacked bar, which takes the round end. */
export const stackEnds = (
  segments: ReadonlyArray<Segment | null>,
): { readonly up: number | null; readonly down: number | null } => {
  let up: number | null = null
  let down: number | null = null
  segments.forEach((segment, index) => {
    if (segment === null) return
    if (segment.to > 0) up = index
    else down = index
  })
  return { up, down }
}

/** A point of a chart, as the components take it: its label and one value per series. */
interface PointLike {
  readonly values: ReadonlyArray<number | null>
}

const finite = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value)

/**
 * The smallest and largest values the axis must show: of every value, or of the stacks' ends when
 * `stacked`. `[0, 0]` when there is none.
 */
export const valueExtent = (points: ReadonlyArray<PointLike>, stacked = false): Interval => {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (const point of points) {
    if (stacked) {
      let up = 0
      let down = 0
      for (const value of point.values) {
        if (!finite(value)) continue
        if (value > 0) up += value
        else down += value
      }
      if (point.values.some(finite)) {
        min = Math.min(min, down, up)
        max = Math.max(max, up, down)
      }
    } else {
      for (const value of point.values) {
        if (!finite(value)) continue
        min = Math.min(min, value)
        max = Math.max(max, value)
      }
    }
  }
  return min === Number.POSITIVE_INFINITY ? [0, 0] : [min, max]
}

/** Whether every value is a whole number: the axis then steps by whole numbers too. */
export const allIntegers = (points: ReadonlyArray<PointLike>): boolean =>
  points.every((point) => point.values.every((value) => !finite(value) || Number.isInteger(value)))

/** Whether a chart has anything to draw: at least one point holding a value. */
export const hasValues = (points: ReadonlyArray<PointLike>): boolean =>
  points.some((point) => point.values.some(finite))

/**
 * The width of a label in the axes' 11 px type, estimated without a DOM (an average glyph is
 * about 0.6 em): enough to thin labels and size margins.
 */
export const estimateTextWidth = (text: string, fontSize = 11): number =>
  Math.ceil([...text].length * fontSize * 0.6)

/**
 * Every how many labels one is written along an axis, so that none overlaps: labels `width` wide,
 * `step` apart, with at least `gap` between them.
 */
export const labelStride = (step: number, width: number, gap = 8): number =>
  step <= 0 ? 1 : Math.max(1, Math.ceil((width + gap) / step))

/** Whether the label at `index` is written, one in `stride`, the first always. */
export const labelShown = (index: number, stride: number): boolean => index % stride === 0

/** A label cut at its end to fit `maxWidth` (estimated), with an ellipsis; whole if it fits. */
export const fitLabel = (text: string, maxWidth: number, fontSize = 11): string => {
  if (estimateTextWidth(text, fontSize) <= maxWidth) return text
  const glyphs = [...text]
  const keep = Math.max(1, Math.floor(maxWidth / (fontSize * 0.6)) - 1)
  return `${glyphs.slice(0, keep).join("").trimEnd()}…`
}

/** A line through points, broken where a point has no value (`null`): one run per stretch. */
export const linePath = (points: ReadonlyArray<PlotPoint | null>): string => {
  const parts: Array<string> = []
  let drawing = false
  for (const point of points) {
    if (point === null) {
      drawing = false
      continue
    }
    parts.push(`${drawing ? "L" : "M"}${px(point[0])},${px(point[1])}`)
    drawing = true
  }
  return parts.join("")
}

/** The runs of points that hold a value, in order: where a line or an area is drawn. */
export const runsOf = (
  points: ReadonlyArray<PlotPoint | null>,
): ReadonlyArray<ReadonlyArray<PlotPoint>> => {
  const runs: Array<Array<PlotPoint>> = []
  let run: Array<PlotPoint> | null = null
  for (const point of points) {
    if (point === null) {
      run = null
      continue
    }
    if (run === null) {
      run = []
      runs.push(run)
    }
    run.push(point)
  }
  return runs
}

/** The area under a line down to `baseline` (a y in pixels), one closed shape per run of values. */
export const areaPath = (points: ReadonlyArray<PlotPoint | null>, baseline: number): string =>
  runsOf(points)
    .filter((run) => run.length > 1)
    .map((run) => {
      const first = run[0] as PlotPoint
      const last = run[run.length - 1] as PlotPoint
      const top = run.map(([x, y]) => `L${px(x)},${px(y)}`).join("")
      return `M${px(first[0])},${px(baseline)}${top}L${px(last[0])},${px(baseline)}Z`
    })
    .join("")

/** The edge of a bar where its value ends: it takes the round corners, the baseline stays square. */
export type BarEnd = "top" | "bottom" | "left" | "right"

/**
 * A bar from `(x, y)`, `width` by `height`, its two corners at `end` rounded by `radius` (cut
 * down to what the bar can hold); square everywhere when `end` is `null`.
 */
export const barPath = (
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  end: BarEnd | null,
): string => {
  const w = Math.max(0, width)
  const h = Math.max(0, height)
  const x0 = px(x)
  const y0 = px(y)
  const x1 = px(x + w)
  const y1 = px(y + h)
  if (end === null || radius <= 0 || w === 0 || h === 0) {
    return `M${x0},${y0}H${x1}V${y1}H${x0}Z`
  }
  const vertical = end === "top" || end === "bottom"
  const r = px(Math.min(radius, vertical ? w / 2 : h / 2, vertical ? h : w))
  const arc = `A${r},${r} 0 0 1`
  switch (end) {
    case "top":
      return `M${x0},${y1}V${px(y + r)}${arc} ${px(x + r)},${y0}H${px(x + w - r)}${arc} ${x1},${px(y + r)}V${y1}Z`
    case "bottom":
      return `M${x0},${y0}H${x1}V${px(y + h - r)}${arc} ${px(x + w - r)},${y1}H${px(x + r)}${arc} ${x0},${px(y + h - r)}Z`
    case "right":
      return `M${x0},${y0}H${px(x + w - r)}${arc} ${x1},${px(y + r)}V${px(y + h - r)}${arc} ${px(x + w - r)},${y1}H${x0}Z`
    case "left":
      return `M${x1},${y0}V${y1}H${px(x + r)}${arc} ${x0},${px(y + h - r)}V${px(y + r)}${arc} ${px(x + r)},${y0}Z`
  }
}

/** One slice of a donut: its angles (radians, clockwise from twelve o'clock) and its share. */
export interface Arc {
  /** The slice's place in the values given. */
  readonly index: number
  readonly start: number
  readonly end: number
  /** Its part of the total, 0 to 1. */
  readonly share: number
}

/** The slices of a donut, in order from twelve o'clock; a value of zero or less draws none. */
export const donutArcs = (values: ReadonlyArray<number>): ReadonlyArray<Arc> => {
  const total = values.reduce((sum, value) => (finite(value) && value > 0 ? sum + value : sum), 0)
  if (total <= 0) return []
  const arcs: Array<Arc> = []
  let angle = 0
  values.forEach((value, index) => {
    if (!finite(value) || value <= 0) return
    const share = value / total
    const end = angle + share * Math.PI * 2
    arcs.push({ index, start: angle, end, share })
    angle = end
  })
  return arcs
}

/** The point at `angle` (clockwise from twelve o'clock) on a circle of radius `r` around `(cx, cy)`. */
export const polar = (cx: number, cy: number, r: number, angle: number): PlotPoint => [
  cx + r * Math.sin(angle),
  cy - r * Math.cos(angle),
]

/**
 * A ring slice from `start` to `end`, between radii `inner` and `outer`, with a `gap` of surface
 * (in pixels, the same width at both radii) on its sides. A whole turn is a full ring.
 */
export const arcPath = (
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  start: number,
  end: number,
  gap = 2,
): string => {
  const sweep = end - start
  if (sweep <= 0 || outer <= 0) return ""
  const point = (r: number, angle: number) => {
    const [x, y] = polar(cx, cy, r, angle)
    return `${px(x)},${px(y)}`
  }
  if (sweep >= Math.PI * 2 - 1e-6) {
    const ring = (r: number, clockwise: 0 | 1) =>
      `M${point(r, 0)}A${px(r)},${px(r)} 0 1 ${clockwise} ${point(r, Math.PI)}A${px(r)},${px(r)} 0 1 ${clockwise} ${point(r, 0)}Z`
    return inner > 0 ? `${ring(outer, 1)}${ring(inner, 0)}` : ring(outer, 1)
  }
  const middle = (start + end) / 2
  const padded = (r: number): Interval => {
    const half = r > 0 ? gap / 2 / r : 0
    return sweep > half * 2 ? [start + half, end - half] : [middle, middle]
  }
  const [o0, o1] = padded(outer)
  const large = o1 - o0 > Math.PI ? 1 : 0
  const head = `M${point(outer, o0)}A${px(outer)},${px(outer)} 0 ${large} 1 ${point(outer, o1)}`
  if (inner <= 0) return `${head}L${px(cx)},${px(cy)}Z`
  const [i0, i1] = padded(inner)
  const largeInner = i1 - i0 > Math.PI ? 1 : 0
  return `${head}L${point(inner, i1)}A${px(inner)},${px(inner)} 0 ${largeInner} 0 ${point(inner, i0)}Z`
}

/** A slice of a donut as the components take it. */
export interface SliceLike {
  readonly label: string
  readonly value: number
}

/**
 * At most `max` slices, so that no colour is used twice: the `max - 1` largest keep their place
 * and the rest fold into one last slice named `other`. As many as `max` stay as they are.
 */
export const foldSlices = <S extends SliceLike>(
  slices: ReadonlyArray<S>,
  max: number,
  other: string,
): ReadonlyArray<SliceLike> => {
  if (slices.length <= max) return slices
  const kept = new Set(
    slices
      .map((slice, index) => ({ index, value: finite(slice.value) ? slice.value : 0 }))
      .sort((a, b) => b.value - a.value || a.index - b.index)
      .slice(0, Math.max(0, max - 1))
      .map(({ index }) => index),
  )
  const rest = slices.reduce(
    (sum, slice, index) =>
      kept.has(index) || !finite(slice.value) || slice.value <= 0 ? sum : sum + slice.value,
    0,
  )
  return [...slices.filter((_, index) => kept.has(index)), { label: other, value: rest }]
}

/** Where a value sits between `min` and `max`, kept inside. */
export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max))

/**
 * How an axis writes its ticks: compact once it reaches ten thousand (10 k, 20 k), else in full
 * with the decimals its step needs and no more.
 */
export const tickNumberFormat = (ticks: Ticks): Intl.NumberFormatOptions => {
  const reach = Math.max(Math.abs(ticks.min), Math.abs(ticks.max))
  if (reach >= 10_000) return { notation: "compact", maximumFractionDigits: 1 }
  const decimals = stepDecimals(ticks.step)
  return { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
}

/** Where a tooltip goes beside its anchor, in the viewport (it is fixed, above everything). */
export interface TooltipPlacement {
  /** The side of the anchor the tooltip sits on. */
  readonly side: "left" | "right"
  /** From the viewport's edge on the other side: CSS `left` for `right`, `right` for `left`. */
  readonly offset: number
  readonly top: number
}

/**
 * The place of a tooltip about `height` tall next to `(x, y)`, a point of a chart whose box sits
 * at `chart` in the viewport: right of the anchor in the chart's left half, left of it in its
 * right half (towards the chart, away from its edge); vertically centred on it, 8 px inside the
 * viewport.
 */
export const tooltipPlacement = (
  x: number,
  y: number,
  chart: { readonly left: number; readonly top: number; readonly width: number },
  viewport: { readonly width: number; readonly height: number },
  height: number,
  gap = 12,
): TooltipPlacement => {
  const left = x > chart.width / 2
  return {
    side: left ? "left" : "right",
    offset: left ? viewport.width - (chart.left + x) + gap : chart.left + x + gap,
    top: clamp(chart.top + y - height / 2, 8, viewport.height - height - 8),
  }
}
