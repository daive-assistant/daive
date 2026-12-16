import { cx } from "../internal/cx.ts"
import { Tooltip } from "../overlay/Tooltip.tsx"

export interface PriorityIconProps {
  /**
   * Linear's scale: 0 none, 1 urgent, 2 high, 3 medium, 4 low. Anything else draws as none.
   */
  readonly priority: number
  /** Its word ("Urgent", "High"): the tooltip and the accessible name. */
  readonly label: string
  /** Without the tooltip, where the word is written beside it (a menu). */
  readonly bare?: boolean | undefined
  readonly className?: string | undefined
}

const BARS = [5, 8.5, 12] as const
const DASHES = [1.5, 6.5, 11.5] as const

/**
 * How urgent something is, v0's: urgent is a filled square with an exclamation mark; high, medium
 * and low are three bars, three, two or one of them filled; none is three dashes. Each is told by
 * its shape, never by color alone, and named by `label`.
 */
export const PriorityIcon = ({ priority, label, bare = false, className }: PriorityIconProps) => {
  const level = Number.isInteger(priority) && priority >= 0 && priority <= 4 ? priority : 0
  const filled = level === 0 ? 0 : 5 - level
  const icon = (
    <span
      role="img"
      aria-label={label}
      className={cx("inline-flex size-4 shrink-0 text-secondary", className)}
    >
      <svg viewBox="0 0 16 16" className="size-4" aria-hidden>
        {level === 1 ? (
          <>
            <rect width="16" height="16" rx="3.5" className="fill-waiting-dot" />
            <rect x="7" y="3.5" width="2" height="6" rx="1" className="fill-white" />
            <rect x="7" y="11" width="2" height="2" rx="1" className="fill-white" />
          </>
        ) : level === 0 ? (
          DASHES.map((x) => (
            <rect
              key={x}
              x={x}
              y="7.25"
              width="3"
              height="1.5"
              rx="0.75"
              className="fill-current opacity-50"
            />
          ))
        ) : (
          BARS.map((height, bar) => (
            <rect
              key={height}
              x={1.5 + bar * 5}
              y={14 - height}
              width="3"
              height={height}
              rx="1"
              className={cx("fill-current", bar < filled ? undefined : "opacity-25")}
            />
          ))
        )}
      </svg>
    </span>
  )
  return bare ? icon : <Tooltip content={label}>{icon}</Tooltip>
}
