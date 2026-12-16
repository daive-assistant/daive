import { cx } from "../internal/cx.ts"

export interface ProgressBarProps {
  readonly value: number
  readonly max: number
  /** `accent` violet while under way, `waiting` amber for what is missing; `success` once full. */
  readonly tone?: "accent" | "waiting" | undefined
  /** What it measures, for screen readers: "2 of 3 tasks". */
  readonly label: string
  readonly className?: string | undefined
}

/** A thin bar, v0's: 4 px, rounded, its tone while under way, emerald once full. */
export const ProgressBar = ({
  value,
  max,
  tone = "accent",
  label,
  className,
}: ProgressBarProps) => {
  const full = max > 0 && value >= max
  const ratio = max <= 0 ? 0 : Math.min(1, Math.max(0, value / max))
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={cx("block h-1 overflow-hidden rounded-full bg-sunken", className)}
    >
      <span
        className={cx(
          "block h-full rounded-full transition-[width] duration-base",
          full ? "bg-success-dot" : tone === "waiting" ? "bg-waiting-dot" : "bg-accent",
        )}
        style={{ width: `${ratio * 100}%` }}
      />
    </span>
  )
}
