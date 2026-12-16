import { cx } from "../internal/cx.ts"
import { useFormatters } from "../internal/i18n.tsx"
import { useNow } from "../internal/useNow.ts"
import { Tooltip } from "../overlay/Tooltip.tsx"

export interface RelativeTimeProps {
  /** Epoch milliseconds. */
  readonly at: number
  /** Keeps it true as time passes (one shared 30 s clock); default true. */
  readonly live?: boolean | undefined
  readonly className?: string | undefined
}

/**
 * "just now", "3 minutes ago", "yesterday at 2:02 PM", then the date after 7 days; the full date
 * in a tooltip and in `dateTime`.
 */
export const RelativeTime = ({ at, live = true, className }: RelativeTimeProps) => {
  const f = useFormatters()
  const now = useNow(live)
  return (
    <Tooltip content={f.dateTime(at)}>
      <time
        dateTime={new Date(at).toISOString()}
        className={cx("whitespace-nowrap tabular-nums", className)}
      >
        {f.relativeTime(at, Math.max(now, at))}
      </time>
    </Tooltip>
  )
}
