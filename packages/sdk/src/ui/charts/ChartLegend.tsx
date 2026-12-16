import { cx } from "../internal/cx.ts"
import { chartSeriesStyle, markerPath } from "./marks.ts"

/** How a series is keyed: a short stroke with its marker (lines, areas), or the marker alone. */
export type ChartKeyMark = "line" | "shape"

export interface SeriesKeyProps {
  /** The series' place, which gives its colour, shape and dash. */
  readonly index: number
  readonly mark?: ChartKeyMark | undefined
  readonly className?: string | undefined
}

/**
 * The key of a series, drawn as its marks are: its colour, and its shape (and dash, for a line)
 * so that it is never told by colour alone. Decorative: the label beside it names the series.
 */
export const SeriesKey = ({ index, mark = "shape", className }: SeriesKeyProps) => {
  const style = chartSeriesStyle(index)
  if (mark === "line") {
    return (
      <svg
        aria-hidden
        viewBox="0 0 20 10"
        className={cx("h-2.5 w-5 shrink-0 overflow-visible", className)}
      >
        <path
          d="M1,5H19"
          fill="none"
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray={style.dash === "" ? undefined : style.dash}
          className={style.stroke}
        />
        <path
          d={markerPath(style.shape, 10, 5, 7)}
          strokeWidth={3}
          paintOrder="stroke"
          className={cx(style.fill, "stroke-raised")}
        />
      </svg>
    )
  }
  return (
    <svg
      aria-hidden
      viewBox="0 0 10 10"
      className={cx("size-2.5 shrink-0 overflow-visible", className)}
    >
      <path d={markerPath(style.shape, 5, 5, 9)} className={style.fill} />
    </svg>
  )
}

export interface ChartLegendItem {
  readonly key: string
  /** The series' or the slice's name, already translated. */
  readonly label: string
  /** A figure after the label, in the strong ink (a slice's amount). */
  readonly value?: string | undefined
  /** A second figure after it, in the light ink (a slice's share). */
  readonly note?: string | undefined
}

export interface ChartLegendProps {
  /** In the order of the series: the n-th item takes the n-th series' colour and shape. */
  readonly items: ReadonlyArray<ChartLegendItem>
  readonly mark?: ChartKeyMark | undefined
  /** `row` wraps over one or more lines above a chart; `column` lists beside or under it. */
  readonly layout?: "row" | "column" | undefined
  /** The item to bring forward (the others fade); `null` for none. */
  readonly active?: number | null | undefined
  /** The pointer came onto an item (its index) or left them all (`null`). */
  readonly onActiveChange?: ((index: number | null) => void) | undefined
  readonly className?: string | undefined
}

/**
 * The names of a chart's series, each after its key (colour and shape, never colour alone). The
 * labels wear the text inks; only the key carries the series' colour.
 */
export const ChartLegend = ({
  items,
  mark = "shape",
  layout = "row",
  active = null,
  onActiveChange,
  className,
}: ChartLegendProps) => (
  <ul
    className={cx(
      "min-w-0",
      layout === "row" ? "flex flex-wrap gap-x-4 gap-y-1" : "flex flex-col gap-1.5",
      className,
    )}
    onPointerLeave={onActiveChange === undefined ? undefined : () => onActiveChange(null)}
  >
    {items.map((item, index) => (
      <li
        key={item.key}
        className={cx(
          "flex min-w-0 items-center gap-1.5 text-small text-secondary transition-opacity duration-fast",
          active !== null && active !== index && "opacity-50",
        )}
        onPointerEnter={onActiveChange === undefined ? undefined : () => onActiveChange(index)}
      >
        <SeriesKey index={index} mark={mark} />
        <span className="min-w-0 truncate" title={item.label}>
          {item.label}
        </span>
        {item.value === undefined && item.note === undefined ? null : (
          <span className="ml-auto flex shrink-0 items-baseline gap-1.5 pl-2 tabular-nums">
            {item.value === undefined ? null : (
              <span className="font-medium text-primary">{item.value}</span>
            )}
            {item.note === undefined ? null : <span className="text-secondary">{item.note}</span>}
          </span>
        )}
      </li>
    ))}
  </ul>
)
