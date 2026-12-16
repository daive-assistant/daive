/** The pieces the charts share and do not export: the tooltip and the empty state. */
import { ChartColumn } from "lucide-react"
import { createPortal } from "react-dom"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { type ChartKeyMark, SeriesKey } from "./ChartLegend.tsx"
import { tooltipPlacement } from "./scale.ts"
import type { BoxSize } from "./useBoxSize.ts"

/** One line of a tooltip: a series (its place gives its key), its value already written. */
export interface TooltipRow {
  readonly index: number
  readonly label: string
  readonly value: string
}

/** A tooltip's height, estimated before it is drawn: its title, its lines, its total. */
export const tooltipHeight = (rows: number, total: boolean): number =>
  16 + 18 + rows * 20 + (total ? 25 : 0)

/**
 * The readout of a point: the category first, then each series, the value strong before its name.
 * Fixed beside its anchor and above the page (a portal), so that no card's overflow cuts it or
 * scrolls. It repeats what the focused point's name says, so screen readers skip it.
 */
export const ChartTooltip = ({
  title,
  rows,
  total,
  mark,
  anchor,
  box,
  origin,
}: {
  readonly title: string
  readonly rows: ReadonlyArray<TooltipRow>
  /** A last line under a hairline: a stack's total. */
  readonly total?: TooltipRow | undefined
  readonly mark: ChartKeyMark
  /** The point it reads, in the chart's box. */
  readonly anchor: readonly [number, number]
  readonly box: BoxSize
  /** The chart's box in the page, where `anchor` is measured from. */
  readonly origin: HTMLElement | null
}) => {
  if (origin === null || typeof document === "undefined") return null
  const rect = origin.getBoundingClientRect()
  const placement = tooltipPlacement(
    anchor[0],
    anchor[1],
    { left: rect.left, top: rect.top, width: box.width },
    {
      width: document.documentElement.clientWidth || window.innerWidth,
      height: window.innerHeight,
    },
    tooltipHeight(rows.length, total !== undefined),
  )
  return createPortal(
    <div
      aria-hidden
      className="pointer-events-none fixed z-[56] flex max-w-64 min-w-28 flex-col gap-1 rounded-lg border border-default bg-overlay px-2.5 py-2 shadow-md"
      style={{
        top: placement.top,
        ...(placement.side === "right" ? { left: placement.offset } : { right: placement.offset }),
      }}
    >
      <p className="truncate text-caption text-secondary">{title}</p>
      <ul className="flex flex-col gap-0.5">
        {rows.map((row) => (
          <li key={row.index} className="flex min-w-0 items-center gap-2 text-small">
            <SeriesKey index={row.index} mark={mark} />
            <span className="font-semibold text-primary tabular-nums">{row.value}</span>
            <span className="min-w-0 truncate text-secondary">{row.label}</span>
          </li>
        ))}
      </ul>
      {total === undefined ? null : (
        <p className="mt-1 flex items-center gap-2 border-t border-subtle pt-1.5 text-small">
          <span className="w-5 shrink-0" />
          <span className="font-semibold text-primary tabular-nums">{total.value}</span>
          <span className="text-secondary">{total.label}</span>
        </p>
      )}
    </div>,
    document.body,
  )
}

/** What a chart shows when it has nothing to draw: one grey sentence in its box. */
export const ChartEmpty = ({
  ariaLabel,
  height,
  className,
}: {
  readonly ariaLabel: string
  readonly height?: number | undefined
  readonly className?: string | undefined
}) => {
  const t = useT(ComponentsMessages)
  return (
    <div
      className={cx(
        "flex min-w-0 flex-col items-center justify-center gap-2 text-center text-small text-secondary",
        height === undefined && "h-full min-h-40",
        className,
      )}
      style={height === undefined ? undefined : { height }}
    >
      <ChartColumn aria-hidden className="size-5 text-tertiary" />
      <p>
        <span className="sr-only">{ariaLabel}. </span>
        {t("chartEmpty")}
      </p>
    </div>
  )
}
