import type { QuotaWindow } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Tooltip, useNow } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { quotaAtom } from "../data/quota.ts"
import { SessionsWebMessages } from "../messages.ts"
import { keyOf, levelOf, type QuotaLevel, shareOf, untilReset } from "../model/quotaModel.ts"

const BAR_TONES: Record<QuotaLevel, string> = {
  ok: "bg-accent",
  warning: "bg-warning-dot",
  critical: "bg-danger-dot",
}

const SHARE_TONES: Record<QuotaLevel, string> = {
  ok: "text-secondary",
  warning: "text-warning font-medium",
  critical: "text-danger font-semibold",
}

/**
 * The windows of my Claude plan's limits (the session's five hours, the week, each model's week
 * such as Fable's), in the header of the app, aligned right, each with its bar, its share and when
 * it starts again, the bar and the wait left out when the header's room is short (its `@container`).
 * Its place is kept while the first read comes; nothing when the limits do not apply (an API key).
 */
export const QuotaGauges = () => {
  const t = useT(SessionsWebMessages)
  const quota = useAtomValue(quotaAtom)
  if (AsyncResult.isSuccess(quota) && quota.value.windows.length === 0) return null
  const windows = AsyncResult.isSuccess(quota) ? quota.value.windows : []
  return (
    <ul aria-label={t("quotaTitle")} className="flex min-w-0 items-center gap-3 @md:gap-5">
      {windows.map((window) => (
        <li key={keyOf(window)}>
          <QuotaGauge window={window} />
        </li>
      ))}
    </ul>
  )
}

const QuotaGauge = ({ window }: { readonly window: QuotaWindow }) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const now = useNow()
  const level = levelOf(window.utilization)
  const share = f.percent(shareOf(window))
  const short =
    window.kind === "session"
      ? t("quotaSession")
      : window.kind === "week"
        ? t("quotaWeek")
        : (window.model ?? "")
  const long =
    window.kind === "session"
      ? t("quotaSessionLong")
      : window.kind === "week"
        ? t("quotaWeekLong")
        : t("quotaModelLong", { model: window.model ?? "" })
  const left = untilReset(window, now)
  const resetsIn = left === null ? null : f.duration(left)
  return (
    <Tooltip
      side="bottom"
      align="end"
      content={
        <span className="flex flex-col">
          <span>{t("quotaUsed", { window: long, share })}</span>
          {resetsIn !== null && window.resetsAt !== null && (
            <span className="text-tertiary">
              {t("quotaResetsIn", { duration: resetsIn, at: f.dateTime(window.resetsAt) })}
            </span>
          )}
        </span>
      }
    >
      <span className="flex items-center gap-2 whitespace-nowrap text-small">
        <span className="text-secondary">{short}</span>
        {/* The native meter speaks to screen readers; the bar is drawn for the eyes. */}
        <meter className="sr-only" aria-label={long} min={0} max={100} value={window.utilization} />
        <span
          aria-hidden
          className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-strong @md:block"
        >
          <span
            className={`block h-full rounded-full transition-[width] duration-base ${BAR_TONES[level]}`}
            style={{ width: `${shareOf(window) * 100}%` }}
          />
        </span>
        <span className={`tabular-nums ${SHARE_TONES[level]}`}>{share}</span>
        {resetsIn !== null && window.resetsAt !== null && (
          <>
            <span aria-hidden className="hidden text-tertiary tabular-nums @xl:inline">
              {resetsIn}
            </span>
            <span className="sr-only">
              {t("quotaResetsIn", { duration: resetsIn, at: f.dateTime(window.resetsAt) })}
            </span>
          </>
        )}
      </span>
    </Tooltip>
  )
}
