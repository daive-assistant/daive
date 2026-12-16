import type { ReactNode } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { Tooltip } from "../overlay/Tooltip.tsx"
import type { LucideIcon } from "../types.ts"

export interface FilterButtonProps {
  readonly label: ReactNode
  readonly icon?: LucideIcon | undefined
  /** How many it would show, in grey after the label. */
  readonly count?: number | undefined
  /** It is on: violet wash and line. */
  readonly active: boolean
  readonly onClick: () => void
  /** A filter of what failed: red while off. */
  readonly danger?: boolean | undefined
  /** What it keeps, when its label is too short to say it: its tooltip. */
  readonly hint?: ReactNode
  readonly className?: string | undefined
}

/**
 * A quick filter, v0's: 32 px, a line around it, an icon, its label and a count; on, a violet
 * wash. Toggles with `aria-pressed`.
 */
export const FilterButton = ({
  label,
  icon: Icon,
  count,
  active,
  onClick,
  danger = false,
  hint,
  className,
}: FilterButtonProps) => {
  const button = (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        "inline-flex h-control-md shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-body font-medium whitespace-nowrap",
        "ring-1 ring-inset transition-colors duration-fast",
        active
          ? "bg-working-soft text-accent ring-working-line"
          : cx(
              "ring-field-line hover:bg-hover/60",
              danger ? "text-danger" : "text-secondary hover:text-primary",
            ),
        focusRing,
        "focus-visible:outline-offset-0 focus-visible:ring-transparent",
        className,
      )}
    >
      {Icon === undefined ? null : <Icon aria-hidden className="size-3.5 shrink-0" />}
      {label}
      {count === undefined ? null : (
        <span className={cx("text-small tabular-nums", active ? "opacity-70" : "text-tertiary")}>
          {count}
        </span>
      )}
    </button>
  )
  return hint === undefined || hint === null ? button : <Tooltip content={hint}>{button}</Tooltip>
}
