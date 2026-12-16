/**
 * What bar and line charts share: the box that follows its parent's size, the legend, the value
 * axis and its hairlines, the category labels, and the layer of points that the pointer and the
 * keyboard read (one focusable target per category, with its values in its name, and a tooltip).
 */
import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react"
import { cx, focusRingInset } from "../internal/cx.ts"
import { useFormatters, useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { type ChartKeyMark, ChartLegend } from "./ChartLegend.tsx"
import { type CartesianLayout, cartesianLayout } from "./layout.ts"
import { ChartEmpty, ChartTooltip, type TooltipRow, tooltipHeight } from "./parts.tsx"
import {
  allIntegers,
  clamp,
  hasValues,
  type Ticks,
  tickNumberFormat,
  valueExtent,
} from "./scale.ts"
import { FALLBACK_SIZE, useBoxSize } from "./useBoxSize.ts"

/** One series of a chart: its key and its label (already translated text). */
export interface ChartSeries {
  readonly key: string
  readonly label: string
}

/** One point on the x axis: its label and one value per series (`null`: no value). */
export interface ChartPoint {
  readonly x: string
  readonly values: ReadonlyArray<number | null>
}

export interface CartesianChartProps {
  /** In order along the axis; each holds one value per series, in the order of `series`. */
  readonly points: ReadonlyArray<ChartPoint>
  readonly series: ReadonlyArray<ChartSeries>
  /** What the chart shows, for screen readers: "Merge requests opened per week". */
  readonly ariaLabel: string
  /** Writes a value (ticks, tooltip, names); default: the language's number. */
  readonly formatValue?: ((value: number) => string) | undefined
  /** A fixed height in px; by default the chart fills its parent, which gives it a box. */
  readonly height?: number | undefined
  /** The values the axis shows at least, whatever the points hold: `[0, 1]` for shares. */
  readonly extent?: readonly [number, number] | undefined
  readonly className?: string | undefined
}

/** What a chart's marks are drawn from. */
export interface MarksProps {
  readonly layout: CartesianLayout
  readonly points: ReadonlyArray<ChartPoint>
  readonly series: ReadonlyArray<ChartSeries>
  /** The category under the pointer or the keyboard, `null` for none. */
  readonly active: number | null
}

interface CartesianProps extends CartesianChartProps {
  /** How the legend and the tooltip key the series. */
  readonly mark: ChartKeyMark
  readonly horizontal: boolean
  readonly stacked: boolean
  /** The air between bands, as a share of a step. */
  readonly padding: number
  /** The widest label written at a bar's tip, for the room after the plot. */
  readonly endLabelWidth?: ((format: (value: number) => string) => number) | undefined
  readonly renderMarks: (
    props: MarksProps & { readonly format: (value: number) => string },
  ) => ReactNode
}

const finite = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value)

/** The frame of a bar or line chart; `BarChart` and `LineChart` give it their marks. */
/** `found`, widened to hold `wanted` when given. */
const widened = (
  found: readonly [number, number],
  wanted: readonly [number, number] | undefined,
): [number, number] =>
  wanted === undefined
    ? [found[0], found[1]]
    : [Math.min(found[0], wanted[0]), Math.max(found[1], wanted[1])]

export const Cartesian = ({
  points,
  series,
  ariaLabel,
  formatValue,
  height,
  extent,
  className,
  mark,
  horizontal,
  stacked,
  padding,
  endLabelWidth,
  renderMarks,
}: CartesianProps) => {
  const t = useT(ComponentsMessages)
  const f = useFormatters()
  const [plotNode, setPlotNode] = useState<HTMLDivElement | null>(null)
  const targets = useRef<Array<HTMLButtonElement | null>>([])
  const helpId = useId()
  const measured = useBoxSize(plotNode)
  const [hovered, setHovered] = useState<number | null>(null)
  const [focused, setFocused] = useState<number | null>(null)
  const [cursor, setCursor] = useState(0)

  if (points.length === 0 || series.length === 0 || !hasValues(points)) {
    return <ChartEmpty ariaLabel={ariaLabel} height={height} className={className} />
  }

  const box = measured ?? { width: FALLBACK_SIZE.width, height: height ?? FALLBACK_SIZE.height }
  const format = formatValue ?? ((value: number) => f.number(value))
  const formatTicks = (ticks: Ticks) =>
    ticks.values.map((value) =>
      formatValue === undefined ? f.number(value, tickNumberFormat(ticks)) : formatValue(value),
    )
  const layout = cartesianLayout({
    width: box.width,
    height: box.height,
    labels: points.map((point) => point.x),
    extent: widened(valueExtent(points, stacked), extent),
    integer: allIntegers(points),
    horizontal,
    padding,
    formatTicks,
    endLabelWidth: endLabelWidth?.(format),
  })
  const { plot, band } = layout
  const last = points.length - 1
  const active = hovered ?? focused
  const current = clamp(cursor, 0, last)

  const rowsAt = (index: number): ReadonlyArray<TooltipRow> =>
    series.map((one, k) => {
      const value = points[index]?.values[k]
      return {
        index: k,
        label: one.label,
        value: finite(value) ? format(value) : t("chartNoValue"),
      }
    })
  const totalAt = (index: number): TooltipRow | undefined => {
    if (!stacked || series.length < 2) return undefined
    const values = (points[index]?.values ?? []).filter(finite)
    if (values.length === 0) return undefined
    return {
      index: -1,
      label: t("chartTotal"),
      value: format(values.reduce((sum, value) => sum + value, 0)),
    }
  }
  const nameOf = (index: number) => {
    const rows = rowsAt(index)
    const total = totalAt(index)
    return t("chartPoint", {
      x: points[index]?.x ?? "",
      values: f.list(
        [...rows, ...(total === undefined ? [] : [total])].map((row) =>
          t("chartValue", { series: row.label, value: row.value }),
        ),
      ),
    })
  }

  const move = (event: KeyboardEvent, from: number) => {
    const next =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? Math.min(last, from + 1)
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? Math.max(0, from - 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null
    if (next === null) return
    event.preventDefault()
    setCursor(next)
    targets.current[next]?.focus()
  }

  /** Each category's target covers its whole band, labels included: bigger than its marks. */
  const targetRect = (index: number) =>
    horizontal
      ? {
          left: 0,
          top: band.center(index) - band.step / 2,
          width: plot.left + plot.width,
          height: band.step,
        }
      : {
          left: band.center(index) - band.step / 2,
          top: plot.top,
          width: band.step,
          height: box.height - plot.top,
        }

  const tooltipAnchor = (index: number, rows: number, total: boolean): readonly [number, number] =>
    horizontal
      ? [plot.left + plot.width / 2, band.center(index)]
      : [band.center(index), plot.top + tooltipHeight(rows, total) / 2]

  const tickClass = "fill-current text-caption text-secondary tabular-nums"
  const activeRows = active === null ? [] : rowsAt(active)
  const activeTotal = active === null ? undefined : totalAt(active)

  return (
    <div
      className={cx(
        "flex min-w-0 flex-col gap-2",
        height === undefined && "h-full min-h-40",
        className,
      )}
      style={height === undefined ? undefined : { height }}
    >
      {series.length > 1 ? (
        <ChartLegend
          items={series.map((one) => ({ key: one.key, label: one.label }))}
          mark={mark}
        />
      ) : null}
      <div ref={setPlotNode} className="relative min-h-0 flex-1">
        <svg
          role="img"
          aria-label={ariaLabel}
          width={box.width}
          height={box.height}
          viewBox={`0 0 ${box.width} ${box.height}`}
          className="absolute inset-0 overflow-visible"
        >
          <g aria-hidden>
            {layout.ticks.values.map((tick, i) => {
              const at = Math.round(layout.value(tick)) + 0.5
              const zero = tick === 0
              return horizontal ? (
                <g key={tick}>
                  <line
                    x1={at}
                    x2={at}
                    y1={plot.top}
                    y2={plot.top + plot.height}
                    strokeWidth={1}
                    className={zero ? "stroke-strong" : "stroke-default"}
                  />
                  <text
                    x={at}
                    y={plot.top + plot.height + 15}
                    textAnchor="middle"
                    className={tickClass}
                  >
                    {layout.tickLabels[i]}
                  </text>
                </g>
              ) : (
                <g key={tick}>
                  <line
                    x1={plot.left}
                    x2={plot.left + plot.width}
                    y1={at}
                    y2={at}
                    strokeWidth={1}
                    className={zero ? "stroke-strong" : "stroke-default"}
                  />
                  <text x={plot.left - 8} y={at} dy="0.32em" textAnchor="end" className={tickClass}>
                    {layout.tickLabels[i]}
                  </text>
                </g>
              )
            })}
            {layout.categoryLabels.map((label, index) =>
              label === null ? null : horizontal ? (
                <text
                  key={index}
                  x={plot.left - 8}
                  y={band.center(index)}
                  dy="0.32em"
                  textAnchor="end"
                  className={cx(
                    "fill-current text-caption",
                    active === index ? "text-primary" : "text-secondary",
                  )}
                >
                  {label}
                </text>
              ) : (
                <text
                  key={index}
                  x={band.center(index)}
                  y={plot.top + plot.height + 15}
                  textAnchor="middle"
                  className={cx(
                    "fill-current text-caption",
                    active === index ? "text-primary" : "text-secondary",
                  )}
                >
                  {label}
                </text>
              ),
            )}
            {renderMarks({ layout, points, series, active, format })}
          </g>
        </svg>
        {/* biome-ignore lint/a11y/useSemanticElements: the points of a chart, not a form's fieldset. */}
        <div
          role="group"
          aria-label={t("chartValues", { chart: ariaLabel })}
          aria-describedby={helpId}
          className="absolute inset-0"
          onPointerLeave={() => setHovered(null)}
        >
          <span id={helpId} className="sr-only">
            {t("chartKeys")}
          </span>
          {points.map((_, index) => (
            <button
              key={index}
              ref={(node) => {
                targets.current[index] = node
              }}
              type="button"
              tabIndex={index === current ? 0 : -1}
              aria-label={nameOf(index)}
              className={cx(
                "absolute block cursor-default rounded-md border-0 bg-transparent p-0",
                focusRingInset,
              )}
              style={targetRect(index)}
              onPointerEnter={() => setHovered(index)}
              onFocus={() => {
                // The last move wins: the keyboard takes over from where the pointer rests.
                setHovered(null)
                setCursor(index)
                setFocused(index)
              }}
              onBlur={() => setFocused((was) => (was === index ? null : was))}
              onKeyDown={(event) => move(event, index)}
            />
          ))}
        </div>
        {active === null || points[active] === undefined ? null : (
          <ChartTooltip
            title={points[active]?.x ?? ""}
            rows={activeRows}
            total={activeTotal}
            mark={mark}
            anchor={tooltipAnchor(active, activeRows.length, activeTotal !== undefined)}
            box={box}
            origin={plotNode}
          />
        )}
      </div>
    </div>
  )
}
