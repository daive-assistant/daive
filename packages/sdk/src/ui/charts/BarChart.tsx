import { cx } from "../internal/cx.ts"
import {
  Cartesian,
  type CartesianChartProps,
  type ChartPoint,
  type MarksProps,
} from "./Cartesian.tsx"
import { chartSeriesStyle } from "./marks.ts"
import {
  type BarEnd,
  barPath,
  barSlots,
  estimateTextWidth,
  type Segment,
  stackEnds,
  stackValues,
} from "./scale.ts"

export interface BarChartProps extends CartesianChartProps {
  /** The series pile up in one bar per category, instead of standing side by side. */
  readonly stacked?: boolean | undefined
  /** Categories down the left side, bars growing to the right: for long labels, for rankings. */
  readonly horizontal?: boolean | undefined
}

/** Bars are at most this thick, and leave the rest of their band as air. */
const MAX_BAR = 24
/** The round of a bar's end; its baseline stays square. */
const RADIUS = 4
/** The surface between two touching marks. */
const GAP = 2

const finite = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value)

/** Whether each bar's value is written at its tip: one series, side by side, across. */
const labelsAtTips = (seriesCount: number, stacked: boolean, horizontal: boolean) =>
  horizontal && !stacked && seriesCount === 1

/**
 * A bar chart: one bar per category and series, side by side or `stacked`, upright or
 * `horizontal`. Bars grow from zero (negative values below it), at most 24 px thick with a
 * rounded end; a 2 px surface gap parts touching bars and stacked segments. One series, across,
 * writes each value at its bar's tip.
 */
export const BarChart = ({ stacked = false, horizontal = false, ...props }: BarChartProps) => (
  <Cartesian
    {...props}
    mark="shape"
    horizontal={horizontal}
    stacked={stacked}
    padding={0.25}
    endLabelWidth={
      labelsAtTips(props.series.length, stacked, horizontal)
        ? (format) => widestValue(props.points, format)
        : undefined
    }
    renderMarks={(marks) => <BarMarks {...marks} stacked={stacked} horizontal={horizontal} />}
  />
)

const widestValue = (points: ReadonlyArray<ChartPoint>, format: (value: number) => string) =>
  points.reduce((max, point) => {
    const value = point.values[0]
    return finite(value) ? Math.max(max, estimateTextWidth(format(value))) : max
  }, 0)

/** One bar or segment: where it stands across, where it runs along the value axis. */
interface Bar {
  readonly key: string
  readonly series: number
  /** Across: from the band's start, and how thick. */
  readonly offset: number
  readonly thickness: number
  /** Along, in pixels: from the baseline side to the value side. */
  readonly from: number
  readonly to: number
  readonly rounded: boolean
}

const BarMarks = ({
  layout,
  points,
  series,
  active,
  format,
  stacked,
  horizontal,
}: MarksProps & {
  readonly format: (value: number) => string
  readonly stacked: boolean
  readonly horizontal: boolean
}) => {
  const { band, value, zero, plot } = layout
  const slots = barSlots(band.bandwidth, stacked ? 1 : series.length, MAX_BAR, GAP)
  const tips = labelsAtTips(series.length, stacked, horizontal)

  const barsAt = (point: ChartPoint, index: number): ReadonlyArray<Bar> => {
    if (stacked) {
      const segments: ReadonlyArray<Segment | null> = stackValues(point.values)
      const ends = stackEnds(segments)
      return segments.flatMap((segment, k) => {
        if (segment === null) return []
        const outermost = k === ends.up || k === ends.down
        let from = value(segment.from)
        let to = value(segment.to)
        const direction = Math.sign(to - from)
        // The surface gap between segments: half on each side of a joint.
        if (segment.from !== 0) from += (direction * GAP) / 2
        if (!outermost) to -= (direction * GAP) / 2
        if (Math.abs(to - from) < 0.5) return []
        return [
          {
            key: `${index}-${k}`,
            series: k,
            offset: slots.offsets[0] ?? 0,
            thickness: slots.thickness,
            from,
            to,
            rounded: outermost,
          },
        ]
      })
    }
    return point.values.flatMap((v, k) => {
      if (!finite(v) || v === 0) return []
      const to = value(v)
      // A value too small to see still shows as a 1 px bar.
      const run = to - zero
      const toward = Math.sign(run) || (horizontal ? Math.sign(v) : -Math.sign(v))
      const shown = Math.abs(run) < 1 ? zero + toward : to
      return [
        {
          key: `${index}-${k}`,
          series: k,
          offset: slots.offsets[k] ?? 0,
          thickness: slots.thickness,
          from: zero,
          to: shown,
          rounded: true,
        },
      ]
    })
  }

  return (
    <g>
      {active === null ? null : horizontal ? (
        <rect
          x={plot.left}
          y={band.center(active) - band.step / 2}
          width={plot.width}
          height={band.step}
          className="fill-hover"
        />
      ) : (
        <rect
          x={band.center(active) - band.step / 2}
          y={plot.top}
          width={band.step}
          height={plot.height}
          className="fill-hover"
        />
      )}
      {points.map((point, index) =>
        barsAt(point, index).map((bar) => {
          const start = band.start(index) + bar.offset
          const low = Math.min(bar.from, bar.to)
          const length = Math.abs(bar.to - bar.from)
          const end: BarEnd | null = !bar.rounded
            ? null
            : horizontal
              ? bar.to >= bar.from
                ? "right"
                : "left"
              : bar.to <= bar.from
                ? "top"
                : "bottom"
          const d = horizontal
            ? barPath(low, start, length, bar.thickness, RADIUS, end)
            : barPath(start, low, bar.thickness, length, RADIUS, end)
          return <path key={bar.key} d={d} className={chartSeriesStyle(bar.series).fill} />
        }),
      )}
      {tips
        ? points.map((point, index) => {
            const v = point.values[0]
            if (!finite(v)) return null
            const at = value(v)
            const after = v >= 0
            return (
              <text
                key={index}
                x={after ? Math.max(at, zero) + 6 : Math.min(at, zero) - 6}
                y={band.center(index)}
                dy="0.32em"
                textAnchor={after ? "start" : "end"}
                className={cx(
                  "fill-current text-caption tabular-nums",
                  active === index ? "text-primary" : "text-secondary",
                )}
              >
                {format(v)}
              </text>
            )
          })
        : null}
    </g>
  )
}
