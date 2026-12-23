import type { QuotaWindow } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { useNow } from "@daive/sdk/ui"
import { SessionsWebMessages } from "../messages.ts"
import { keyOf, levelOf, type QuotaLevel, shareOf, untilReset } from "../model/quotaModel.ts"

const BAR_TONES: Record<QuotaLevel, string> = {
  ok: "bg-accent",
  warning: "bg-warning-dot",
  critical: "bg-danger-dot",
}

const SHARE_TONES: Record<QuotaLevel, string> = {
  ok: "text-primary",
  warning: "text-warning font-medium",
  critical: "text-danger font-semibold",
}

/** A window's name in full: "5-hour session", "Week, all models", "Fable week". */
export const useWindowName = () => {
  const t = useT(SessionsWebMessages)
  return (window: QuotaWindow): string =>
    window.kind === "session"
      ? t("quotaSessionLong")
      : window.kind === "week"
        ? t("quotaWeekLong")
        : t("quotaModelLong", { model: window.model ?? "" })
}

/**
 * The windows of my Claude plan's limits (the session's five hours, the week, each model's week
 * such as Fable's), one under the other in the menu of Claude's limit, each with its bar, its
 * share and when it starts again.
 */
export const QuotaGauges = ({ windows }: { readonly windows: ReadonlyArray<QuotaWindow> }) => {
  const t = useT(SessionsWebMessages)
  return (
    <ul aria-label={t("quotaTitle")} className="flex flex-col gap-3">
      {windows.map((window) => (
        <QuotaGauge key={keyOf(window)} window={window} />
      ))}
    </ul>
  )
}

const QuotaGauge = ({ window }: { readonly window: QuotaWindow }) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const now = useNow()
  const nameOf = useWindowName()
  const level = levelOf(window.utilization)
  const left = untilReset(window, now)
  return (
    <li className="flex flex-col gap-1">
      <span className="flex items-baseline justify-between gap-3">
        <span className="font-medium text-primary">{nameOf(window)}</span>
        <span className={`tabular-nums ${SHARE_TONES[level]}`}>{f.percent(shareOf(window))}</span>
      </span>
      {/* The native meter speaks to screen readers; the bar is drawn for the eyes. */}
      <meter
        className="sr-only"
        aria-label={nameOf(window)}
        min={0}
        max={100}
        value={window.utilization}
      />
      <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-strong">
        <span
          className={`block h-full rounded-full transition-[width] duration-base ${BAR_TONES[level]}`}
          style={{ width: `${shareOf(window) * 100}%` }}
        />
      </span>
      {left === null || window.resetsAt === null ? null : (
        <span className="text-tertiary tabular-nums">
          {t("quotaResetsIn", { duration: f.duration(left), at: f.dateTime(window.resetsAt) })}
        </span>
      )}
    </li>
  )
}
