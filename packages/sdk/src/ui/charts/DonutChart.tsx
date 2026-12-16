import { useState } from "react"
import { cx } from "../internal/cx.ts"
import { useFormatters, useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { ChartLegend } from "./ChartLegend.tsx"
import { CHART_COLORS, chartSeriesStyle } from "./marks.ts"
import { ChartEmpty, ChartTooltip } from "./parts.tsx"
import { arcPath, donutArcs, foldSlices, polar } from "./scale.ts"
import { FALLBACK_SIZE, useBoxSize } from "./useBoxSize.ts"

/** One part of the whole: its name (already translated) and its amount. */
export interface DonutSlice {
  readonly label: string
  readonly value: number
}

export interface DonutChartProps {
  /** In the order they go round from twelve o'clock; past six, the smallest fold into "Other". */
  readonly slices: ReadonlyArray<DonutSlice>
  /** What the chart shows, for screen readers: "Issues by label". */
  readonly ariaLabel: string
  /** Writes an amount (centre, legend, tooltip); default: the language's number. */
  readonly formatValue?: ((value: number) => string) | undefined
  /** A fixed height in px; by default the chart fills its parent, which gives it a box. */
  readonly height?: number | undefined
  readonly className?: string | undefined
}

/** The hole, as a share of the radius. */
const HOLE = 0.62

/**
 * A whole split into parts: a ring of slices with a 2 px surface gap between them, the total in
 * its hole, and a legend that names every part with its amount and its share (so nothing hangs
 * on the colours, nor on the pointer). Beside the ring when the box is wide, under it otherwise.
 */
export const DonutChart = ({
  slices,
  ariaLabel,
  formatValue,
  height,
  className,
}: DonutChartProps) => {
  const t = useT(ComponentsMessages)
  const f = useFormatters()
  const [rootNode, setRootNode] = useState<HTMLDivElement | null>(null)
  const [ringNode, setRingNode] = useState<HTMLDivElement | null>(null)
  const root = useBoxSize(rootNode)
  const ring = useBoxSize(ringNode)
  const [active, setActive] = useState<number | null>(null)

  const shown = foldSlices(slices, CHART_COLORS, t("chartOther"))
  const arcs = donutArcs(shown.map((slice) => slice.value))
  if (arcs.length === 0) {
    return <ChartEmpty ariaLabel={ariaLabel} height={height} className={className} />
  }

  const format = formatValue ?? ((value: number) => f.number(value))
  const total = arcs.reduce((sum, arc) => sum + (shown[arc.index]?.value ?? 0), 0)
  const wide = root !== null && root.width >= root.height * 1.5 + 120
  const box = ring ?? {
    width: FALLBACK_SIZE.height,
    height: Math.min(FALLBACK_SIZE.height, height ?? FALLBACK_SIZE.height),
  }
  const size = Math.max(0, Math.min(box.width, box.height))
  const cx0 = box.width / 2
  const cy0 = box.height / 2
  const outer = Math.max(0, size / 2 - 2)
  const inner = outer * HOLE
  const activeArc = arcs.find((arc) => arc.index === active)
  const shareOf = (index: number) => {
    const value = shown[index]?.value ?? 0
    return total > 0 && value > 0 ? f.percent(value / total) : f.percent(0)
  }

  return (
    <div
      ref={setRootNode}
      className={cx(
        "flex min-w-0 gap-4",
        wide ? "flex-row items-center" : "flex-col",
        height === undefined && "h-full min-h-40",
        className,
      )}
      style={height === undefined ? undefined : { height }}
    >
      <div
        ref={setRingNode}
        className={cx("relative min-h-0 min-w-0", wide ? "h-full flex-1" : "w-full flex-1")}
      >
        <svg
          role="img"
          aria-label={ariaLabel}
          width={box.width}
          height={box.height}
          viewBox={`0 0 ${box.width} ${box.height}`}
          className="absolute inset-0"
          onPointerLeave={() => setActive(null)}
        >
          {arcs.map((arc) => (
            <path
              key={arc.index}
              d={arcPath(cx0, cy0, outer, inner, arc.start, arc.end, 2)}
              className={cx(
                chartSeriesStyle(arc.index).fill,
                "transition-opacity duration-fast",
                active !== null && active !== arc.index && "opacity-40",
              )}
              onPointerEnter={() => setActive(arc.index)}
            />
          ))}
          {inner >= 28 ? (
            <g aria-hidden>
              <text
                x={cx0}
                y={cy0}
                dy={inner >= 44 ? "-0.1em" : "0.35em"}
                textAnchor="middle"
                className="fill-current text-title font-semibold text-primary tabular-nums"
              >
                {format(total)}
              </text>
              {inner >= 44 ? (
                <text
                  x={cx0}
                  y={cy0}
                  dy="1.4em"
                  textAnchor="middle"
                  className="fill-current text-caption text-secondary"
                >
                  {t("chartTotal")}
                </text>
              ) : null}
            </g>
          ) : null}
        </svg>
        {activeArc === undefined ? null : (
          <ChartTooltip
            title={shown[activeArc.index]?.label ?? ""}
            rows={[
              {
                index: activeArc.index,
                label: shareOf(activeArc.index),
                value: format(shown[activeArc.index]?.value ?? 0),
              },
            ]}
            mark="shape"
            anchor={polar(cx0, cy0, (outer + inner) / 2, (activeArc.start + activeArc.end) / 2)}
            box={box}
            origin={ringNode}
          />
        )}
      </div>
      <ChartLegend
        layout="column"
        className={cx("shrink-0 overflow-auto", wide ? "max-h-full w-1/2 max-w-72" : "max-h-1/2")}
        items={shown.map((slice, index) => ({
          key: `${index}-${slice.label}`,
          label: slice.label,
          value: format(slice.value),
          note: shareOf(index),
        }))}
        active={active}
        onActiveChange={setActive}
      />
    </div>
  )
}
