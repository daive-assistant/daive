import { cx } from "../internal/cx.ts"
import { Cartesian, type CartesianChartProps, type MarksProps } from "./Cartesian.tsx"
import { chartSeriesStyle, markerPath } from "./marks.ts"
import { areaPath, linePath, type PlotPoint } from "./scale.ts"

export interface LineChartProps extends CartesianChartProps {
  /** A light wash of each series' colour under its line, down to zero. */
  readonly area?: boolean | undefined
}

/** A marker, and a bigger one on the point under the pointer or the keyboard. */
const MARKER = 8
const MARKER_ACTIVE = 10
/** Under this many pixels between points, only the last point (and lone ones) take a marker. */
const DENSE = 20

const finite = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value)

/**
 * A line chart: one 2 px line per series across the categories, each with its own dash and
 * marker shape, broken where a value is missing; with `area`, a 10 % wash of its colour under it.
 * A hairline follows the pointer and the keyboard to the nearest category; the tooltip reads
 * every series there.
 */
export const LineChart = ({ area = false, ...props }: LineChartProps) => (
  <Cartesian
    {...props}
    mark="line"
    horizontal={false}
    stacked={false}
    padding={0}
    renderMarks={(marks) => <LineMarks {...marks} area={area} />}
  />
)

const LineMarks = ({
  layout,
  points,
  series,
  active,
  area,
}: MarksProps & { readonly area: boolean }) => {
  const { band, value, zero, plot } = layout
  const lines = series.map((_, k) =>
    points.map((point, index): PlotPoint | null => {
      const v = point.values[k]
      return finite(v) ? [band.center(index), value(v)] : null
    }),
  )
  const dense = band.step < DENSE
  /** The points that take a marker: all when there is room; else the last one, and lone ones. */
  const marked = (line: ReadonlyArray<PlotPoint | null>): ReadonlyArray<number> => {
    const indices: Array<number> = []
    let last = -1
    line.forEach((point, index) => {
      if (point === null) return
      last = index
      const alone = (line[index - 1] ?? null) === null && (line[index + 1] ?? null) === null
      if (!dense || alone) indices.push(index)
    })
    if (dense && last >= 0 && !indices.includes(last)) indices.push(last)
    return indices
  }
  return (
    <g>
      {area
        ? lines.map((line, k) => (
            <path
              key={k}
              d={areaPath(line, zero)}
              fillOpacity={0.1}
              className={chartSeriesStyle(k).fill}
            />
          ))
        : null}
      {active === null ? null : (
        <line
          x1={Math.round(band.center(active)) + 0.5}
          x2={Math.round(band.center(active)) + 0.5}
          y1={plot.top}
          y2={plot.top + plot.height}
          strokeWidth={1}
          className="stroke-strong"
        />
      )}
      {lines.map((line, k) => {
        const style = chartSeriesStyle(k)
        return (
          <path
            key={k}
            d={linePath(line)}
            fill="none"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            strokeDasharray={style.dash === "" ? undefined : style.dash}
            className={style.stroke}
          />
        )
      })}
      {lines.map((line, k) => {
        const style = chartSeriesStyle(k)
        return (
          <g key={k}>
            {marked(line).map((index) => {
              const point = line[index]
              if (point === null || point === undefined || index === active) return null
              return (
                <path
                  key={index}
                  d={markerPath(style.shape, point[0], point[1], MARKER)}
                  strokeWidth={4}
                  paintOrder="stroke"
                  className={cx(style.fill, "stroke-raised")}
                />
              )
            })}
            {active === null || line[active] === null || line[active] === undefined ? null : (
              <path
                d={markerPath(
                  style.shape,
                  (line[active] as PlotPoint)[0],
                  (line[active] as PlotPoint)[1],
                  MARKER_ACTIVE,
                )}
                strokeWidth={4}
                paintOrder="stroke"
                className={cx(style.fill, "stroke-raised")}
              />
            )}
          </g>
        )
      })}
    </g>
  )
}
