import { ToggleGroup } from "radix-ui"
import type { ReactNode } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import type { LucideIcon, Size } from "../types.ts"

export interface SegmentedOption<V extends string> {
  readonly value: V
  readonly label: ReactNode
  readonly icon?: LucideIcon | undefined
  /** A count after the label (filters with counts on list pages). */
  readonly count?: number | undefined
  /** Icon alone: the label becomes the segment's accessible name. */
  readonly iconOnly?: boolean | undefined
  /** Not to choose now; `hint` then says why. */
  readonly disabled?: boolean | undefined
  /** Said on hover: what the segment does, or why it is disabled. */
  readonly hint?: string | undefined
}

export interface SegmentedControlProps<V extends string> {
  readonly value: V
  readonly onChange: (value: V) => void
  /** Two to five options. */
  readonly options: ReadonlyArray<SegmentedOption<V>>
  readonly size?: Size | undefined
  /** Equal widths, filling the container. */
  readonly fill?: boolean | undefined
  readonly "aria-label": string
  readonly className?: string | undefined
}

const TRACK: Readonly<Record<Size, string>> = {
  sm: "h-control-sm",
  md: "h-control-md",
  lg: "h-control-lg",
}

const SEGMENT: Readonly<Record<Size, string>> = {
  sm: "gap-1 px-2 text-small",
  md: "gap-2 px-3 text-body",
  lg: "gap-2 px-3.5 text-body",
}

/** An icon alone: a square segment (v0's theme switch). */
const ICON_SEGMENT: Readonly<Record<Size, string>> = {
  sm: "w-6",
  md: "w-8",
  lg: "w-9",
}

/**
 * One choice among a few, all visible, v0's: a grey track, the chosen segment white and raised
 * (zinc-700 in dark).
 */
export const SegmentedControl = <V extends string>({
  value,
  onChange,
  options,
  size = "md",
  fill = false,
  className,
  ...aria
}: SegmentedControlProps<V>) => (
  <ToggleGroup.Root
    type="single"
    value={value}
    // A click on the selected segment would empty the choice: keep it.
    onValueChange={(next) => {
      if (next !== "") onChange(next as V)
    }}
    aria-label={aria["aria-label"]}
    className={cx(
      fill ? "flex w-full" : "inline-flex w-fit",
      "shrink-0 items-stretch gap-0.5 rounded-lg bg-sunken p-0.5",
      "ring-1 ring-field-line/70 ring-inset",
      TRACK[size],
      className,
    )}
  >
    {options.map((option) => {
      const Icon = option.icon
      return (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          aria-label={
            option.iconOnly && typeof option.label === "string" ? option.label : undefined
          }
          disabled={option.disabled === true}
          title={
            option.hint ??
            (option.iconOnly && typeof option.label === "string" ? option.label : undefined)
          }
          className={cx(
            "inline-flex min-w-0 items-center justify-center rounded-md font-medium whitespace-nowrap select-none",
            "text-secondary transition-[background-color,color,box-shadow] duration-fast",
            "hover:text-primary disabled:cursor-not-allowed disabled:text-disabled disabled:hover:text-disabled",
            "data-[state=on]:bg-raised data-[state=on]:text-primary data-[state=on]:shadow-xs",
            "dark:data-[state=on]:bg-field-hover",
            focusRing,
            fill && "flex-1 basis-0",
            option.iconOnly ? ICON_SEGMENT[size] : SEGMENT[size],
          )}
        >
          {Icon ? <Icon aria-hidden className={size === "sm" ? "size-3.5" : "size-4"} /> : null}
          {option.iconOnly ? (
            typeof option.label === "string" ? null : (
              <span className="sr-only">{option.label}</span>
            )
          ) : (
            <span className="truncate">{option.label}</span>
          )}
          {option.count === undefined ? null : (
            <span className="text-caption text-tertiary tabular-nums">{option.count}</span>
          )}
        </ToggleGroup.Item>
      )
    })}
  </ToggleGroup.Root>
)
