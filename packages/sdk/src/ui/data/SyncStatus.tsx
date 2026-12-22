import { RefreshCw } from "lucide-react"
import type { ReactNode } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Tooltip } from "../overlay/Tooltip.tsx"
import { DaiveLoader } from "../primitives/DaiveLoader.ts"
import { TONE_DOT_TEXT } from "../primitives/tones.ts"
import type { Tone } from "../types.ts"

export interface SyncStatusProps {
  /** `neutral` synced, `working` syncing, `waiting` late, `danger` unreachable. */
  readonly tone: Tone
  /** "Synced 2 minutes ago", "GitLab unreachable since 10:42". */
  readonly label: ReactNode
  /** Makes the icon a button that syncs now. */
  readonly onRefresh?: (() => void) | undefined
  /** More, in a tooltip: "last read 10:40". */
  readonly detail?: ReactNode
  readonly className?: string | undefined
}

/**
 * The calm state of a source: a line, never an error toast. The tone colors the icon only;
 * the words say the state.
 */
export const SyncStatus = ({ tone, label, onRefresh, detail, className }: SyncStatusProps) => {
  const t = useT(ComponentsMessages)
  const syncing = tone === "working"
  const Icon = syncing ? DaiveLoader : RefreshCw
  const icon = (
    <Icon
      aria-hidden
      className={cx(
        "size-3.5 shrink-0",
        tone === "neutral" ? "text-tertiary" : TONE_DOT_TEXT[tone],
        syncing && "animate-rock",
      )}
    />
  )
  const line = (
    <span
      role="status"
      className={cx(
        "inline-flex min-w-0 items-center gap-1.5 text-small text-secondary",
        className,
      )}
    >
      {onRefresh === undefined || syncing ? (
        icon
      ) : (
        <Tooltip content={t("syncNow")}>
          <button
            type="button"
            onClick={onRefresh}
            aria-label={t("syncNow")}
            className={cx(
              "relative -mx-[5px] -my-1 inline-flex size-6 items-center justify-center rounded-md hover:bg-hover",
              focusRing,
            )}
          >
            {icon}
          </button>
        </Tooltip>
      )}
      {detail === undefined ? (
        <span className="truncate">{label}</span>
      ) : (
        <Tooltip content={detail}>
          <span className="truncate">
            {label}
            <span className="sr-only"> · {detail}</span>
          </span>
        </Tooltip>
      )}
    </span>
  )
  return line
}
