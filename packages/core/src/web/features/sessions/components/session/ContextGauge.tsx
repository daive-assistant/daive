import type { ContextUsage } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Tooltip } from "@daive/sdk/ui"
import { SessionsWebMessages } from "../../messages.ts"
import { contextFillOf } from "../../model/activityModel.ts"
import { levelOf, type QuotaLevel } from "../../model/quotaModel.ts"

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

/**
 * The "Context" of the Usage section: how full the session's context window is, its share
 * and its bar, toned as my quotas are; on hover or focus, what the last call of the model held
 * (input, cache read and written, output) and of which model. A dash before the first call.
 */
export const ContextGauge = ({ context }: { readonly context: ContextUsage | null }) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  if (context === null) {
    return (
      <p className="flex justify-between gap-4 text-small">
        <span className="text-secondary">{t("usageContext")}</span>
        <span className="text-primary" title={t("contextNone")}>
          —
        </span>
      </p>
    )
  }
  const fill = contextFillOf(context)
  const tokens = (n: number) => f.number(n)
  const compact = (n: number) => f.number(n, { notation: "compact", maximumFractionDigits: 1 })
  const level = fill.share === null ? "ok" : levelOf(fill.share * 100)
  const summary =
    fill.window === null || fill.share === null
      ? t("contextTokens", { used: tokens(fill.used) })
      : t("contextFill", {
          used: tokens(fill.used),
          window: tokens(fill.window),
          share: f.percent(fill.share),
        })
  const details = [
    { label: t("contextInput"), value: context.inputTokens },
    { label: t("contextCacheRead"), value: context.cacheReadTokens },
    { label: t("contextCacheWrite"), value: context.cacheCreationTokens },
    { label: t("contextOutput"), value: context.outputTokens },
  ]
  return (
    <Tooltip
      side="left"
      align="start"
      content={
        <span className="flex flex-col gap-1 py-0.5">
          <span className="font-medium">{t("contextTitle")}</span>
          <span>{summary}</span>
          <span className="grid grid-cols-[1fr_auto] gap-x-4">
            {details.map(({ label, value }) => (
              <span key={label} className="contents">
                <span className="opacity-80">{label}</span>
                <span className="text-right tabular-nums">{tokens(value)}</span>
              </span>
            ))}
            <span className="opacity-80">{t("contextModel")}</span>
            <span className="truncate text-right font-mono">{context.model}</span>
          </span>
          <span className="opacity-80">{t("contextHint")}</span>
        </span>
      }
    >
      {/* Focusable, so that the keyboard opens the details too. */}
      <div
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the tooltip of the details opens on focus.
        tabIndex={0}
        className="-mx-1 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 rounded-md px-1 text-small focus-visible:outline-2 focus-visible:outline-focus"
      >
        <span className="text-secondary">{t("usageContext")}</span>
        <span className="sr-only">{summary}</span>
        <span aria-hidden className="text-right tabular-nums">
          {fill.window === null || fill.share === null ? (
            <span className="text-primary">{compact(fill.used)}</span>
          ) : (
            <>
              <span className="text-tertiary">
                {compact(fill.used)} / {compact(fill.window)} ·{" "}
              </span>
              <span className={SHARE_TONES[level]}>{f.percent(fill.share)}</span>
            </>
          )}
        </span>
        {fill.window === null || fill.share === null ? null : (
          <>
            {/* The native meter speaks to screen readers; the bar is drawn for the eyes. */}
            <meter
              className="sr-only"
              aria-label={t("contextTitle")}
              min={0}
              max={fill.window}
              value={fill.used}
            />
            <span
              aria-hidden
              className="col-span-2 block h-1.5 overflow-hidden rounded-full bg-strong"
            >
              <span
                className={`block h-full rounded-full transition-[width] duration-base ${BAR_TONES[level]}`}
                style={{ width: `${Math.min(1, fill.share) * 100}%` }}
              />
            </span>
          </>
        )}
      </div>
    </Tooltip>
  )
}
