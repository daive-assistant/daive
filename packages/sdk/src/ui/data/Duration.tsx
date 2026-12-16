import { cx } from "../internal/cx.ts"
import { useFormatters } from "../internal/i18n.tsx"

export interface DurationProps {
  readonly ms: number
  readonly className?: string | undefined
}

/** "1m 12s", "2s", "3h 5m": a `<time>` with tabular figures. */
export const Duration = ({ ms, className }: DurationProps) => {
  const f = useFormatters()
  const seconds = Math.max(0, Math.round(ms / 1000))
  return (
    <time dateTime={`PT${seconds}S`} className={cx("whitespace-nowrap tabular-nums", className)}>
      {f.duration(ms)}
    </time>
  )
}
