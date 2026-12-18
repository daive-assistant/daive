import type { ContextUsage } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Tooltip } from "@daive/sdk/ui"
import { SessionsWebMessages } from "../../messages.ts"
import { contextFillOf } from "../../model/activityModel.ts"
import { levelOf, type QuotaLevel } from "../../model/quotaModel.ts"

const TONES: Record<QuotaLevel, string> = {
  ok: "text-secondary",
  warning: "text-warning font-medium",
  critical: "text-danger font-semibold",
}

/** The gauge's ring: a quarter at 25 %, full at 100 % and beyond. */
const Ring = ({ share }: { readonly share: number }) => {
  const radius = 5.5
  const length = 2 * Math.PI * radius
  return (
    <svg aria-hidden viewBox="0 0 14 14" className="size-3.5 shrink-0 -rotate-90">
      <circle cx="7" cy="7" r={radius} fill="none" strokeWidth="2" className="stroke-strong" />
      <circle
        cx="7"
        cy="7"
        r={radius}
        fill="none"
        strokeWidth="2"
        stroke="currentColor"
        strokeDasharray={`${Math.min(1, share) * length} ${length}`}
      />
    </svg>
  )
}

/**
 * How full the session's context is, in the header: a ring and `Context 62%`, toned as my quotas
 * are and never by its tone alone; on hover or focus, `124k of 200k tokens`. In a narrow header,
 * the ring and the share alone. Nothing before Claude Code told the window.
 */
export const ContextMeter = ({ context }: { readonly context: ContextUsage | null }) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  if (context === null) return null
  const fill = contextFillOf(context)
  if (fill.window === null || fill.share === null) return null
  const compact = (n: number) => f.number(n, { notation: "compact", maximumFractionDigits: 0 })
  const share = f.percent(fill.share)
  const hint = t("contextMeterHint", { used: compact(fill.used), window: compact(fill.window) })
  return (
    <Tooltip content={hint}>
      <span
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the tooltip of the tokens opens on focus.
        tabIndex={0}
        role="img"
        aria-label={`${t("contextMeter", { share })} · ${hint}`}
        data-testid="session-context"
        className={`flex shrink-0 items-center gap-1 rounded-md px-1 text-small whitespace-nowrap tabular-nums focus-visible:outline-2 focus-visible:outline-focus ${TONES[levelOf(fill.share * 100)]}`}
      >
        <Ring share={fill.share} />
        <span aria-hidden className="@max-[36rem]:hidden">
          {t("contextMeter", { share })}
        </span>
        <span aria-hidden className="hidden @max-[36rem]:inline">
          {share}
        </span>
      </span>
    </Tooltip>
  )
}
