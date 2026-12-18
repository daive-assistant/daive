import {
  type Automations,
  aloneHeldUntil,
  type QuotaView,
  type SpendOwner,
  type SpendShare,
} from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Badge, Button, Popover, toast, useNow } from "@daive/sdk/ui"
import { navigate } from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowRight, CirclePause, Play, TrendingUp } from "lucide-react"
import { useEffect } from "react"
import { preferencesAtom, setPreferencesAtom } from "../../settings/index.ts"
import { quotaAtom, quotaMenuAtom } from "../data/quota.ts"
import { SessionsWebMessages } from "../messages.ts"
import { holdUntilOf, spendRouteOf } from "../model/quotaModel.ts"
import { QuotaGauges } from "./QuotaGauges.tsx"

const DAY_MS = 24 * 3_600_000

/** A time of the day, with its date beyond a day from now (a week's reset). */
const useTimeOf = () => {
  const f = useFormatters()
  return (at: number, now: number) => (at - now > DAY_MS ? f.dateTime(at) : f.time(at))
}

/** The automations of my preferences, `null` while they are not read. */
const useAutomations = (): Automations | null => {
  const preferences = useAtomValue(preferencesAtom)
  return AsyncResult.isSuccess(preferences) ? preferences.value.automations : null
}

/** Holds what starts alone until `until`, or releases it (`null`): saved at once. */
const useHold = () => {
  const t = useT(SessionsWebMessages)
  const automations = useAutomations()
  const save = useAtomSet(setPreferencesAtom, { mode: "promiseExit" })
  return async (until: number | null) => {
    if (automations === null) return
    const exit = await save({
      payload: { patch: { automations: { ...automations, pausedUntil: until } } },
    })
    if (Exit.isFailure(exit)) toast({ tone: "danger", title: t("quotaHoldFailed") })
  }
}

/** The name of who spent, and what it is: `review-bot · rule`. */
const useOwnerName = () => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  return (owner: SpendOwner): { readonly name: string; readonly kind: string } => {
    switch (owner._tag) {
      case "Mine":
        return { name: owner.title, kind: t("quotaSpendMine") }
      case "MyRun":
        return { name: text(owner.label), kind: t("quotaSpendRun") }
      case "Rule":
        return { name: text(owner.label), kind: t("quotaSpendRule") }
      case "Plugin":
        return { name: owner.plugin, kind: t("quotaSpendPlugin") }
    }
  }
}

/**
 * The header's gauges as the trigger of the menu of Claude's limit (`g u` opens it too), with
 * "Limit ~2:52 PM" when the pace fills a window before it resets. Nothing when the limits do not
 * apply (an API key).
 */
export const QuotaMenu = () => {
  const t = useT(SessionsWebMessages)
  const quota = useAtomValue(quotaAtom)
  const [open, setOpen] = useAtom(quotaMenuAtom)
  const now = useNow()
  const timeOf = useTimeOf()
  const view = AsyncResult.isSuccess(quota) ? quota.value : null
  if (view !== null && view.windows.length === 0) return null
  const forecast = view?.forecast ?? null
  return (
    <Popover
      open={open && view !== null}
      onOpenChange={setOpen}
      align="end"
      focusPanel
      className="w-[440px] max-w-[calc(100vw-16px)] p-3"
      aria-label={t("quotaMenuTitle")}
      trigger={
        <button
          type="button"
          title={t("quotaMenuOpen")}
          className="flex min-w-0 items-center gap-3 rounded-lg px-1.5 py-0.5 hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus @md:gap-5"
        >
          <QuotaGauges />
          {forecast === null ? null : (
            <Badge tone="warning" icon={TrendingUp}>
              {t("quotaForecastPill", { time: timeOf(forecast.at, now) })}
            </Badge>
          )}
        </button>
      }
    >
      {view === null ? null : <QuotaMenuBody view={view} onDone={() => setOpen(false)} />}
    </Popover>
  )
}

/** The menu: the window, where the pace leads, who spent, and the hold of automatic work. */
const QuotaMenuBody = ({
  view,
  onDone,
}: {
  readonly view: QuotaView
  readonly onDone: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const now = useNow()
  const timeOf = useTimeOf()
  const ownerName = useOwnerName()
  const automations = useAutomations()
  const hold = useHold()
  const forecast = view.forecast
  const shown =
    view.windows.find((window) => window.kind === (forecast?.window ?? "session")) ??
    view.windows[0]
  const resetsAt = shown?.resetsAt ?? null
  const holdUntil = holdUntilOf(view, now)
  const heldUntil = automations === null ? null : aloneHeldUntil(automations, now)
  const held = heldUntil !== null && automations?.paused !== true
  const top = view.spend.find((row) => row.owner !== null)?.owner ?? null
  const topRoute = top === null ? null : spendRouteOf(top)
  const openTop = () => {
    if (topRoute === null) return
    onDone()
    navigate(topRoute)
  }
  const holdNow = () => {
    if (holdUntil !== null && heldUntil === null) void hold(holdUntil)
  }
  const release = () => {
    if (held) void hold(null)
  }
  // `H`, `R` and Enter count in the menu only: the app's shortcuts are off inside a dialog.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return
      const focused = document.activeElement
      const onControl = focused instanceof HTMLElement && focused.closest("button, a, input")
      if (event.key === "h" || event.key === "H") holdNow()
      else if (event.key === "r" || event.key === "R") release()
      else if (event.key === "Enter" && onControl === null) openTop()
      else return
      event.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })
  const named = view.spend.filter((row) => row.owner !== null)
  const only = view.spend.length === 1 ? (view.spend[0]?.owner ?? null) : null
  return (
    <div className="flex flex-col gap-3 text-small">
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold text-primary">{t("quotaMenuTitle")}</h2>
        {shown === undefined ? null : (
          <p className="text-secondary">
            {t("quotaMenuWindow", {
              window: shown.kind === "week" ? t("quotaMenuWeek") : t("quotaMenuSession"),
              share: f.percent(Math.min(1, Math.max(0, shown.utilization / 100))),
              time: resetsAt === null ? "—" : timeOf(resetsAt, now),
            })}
          </p>
        )}
        <p className="text-secondary">
          {forecast !== null
            ? t("quotaForecast", {
                at: timeOf(forecast.at, now),
                earliest: timeOf(forecast.earliest, now),
                latest: timeOf(forecast.latest, now),
              })
            : resetsAt !== null
              ? t("quotaNoForecast", { time: timeOf(resetsAt, now) })
              : t("quotaNoForecastUnknown")}
        </p>
        {view.outside ? <p className="text-warning">{t("quotaOutside")}</p> : null}
      </div>
      <section className="flex flex-col gap-1.5" aria-label={t("quotaSpendTitle")}>
        <h3 className="font-medium text-secondary">{t("quotaSpendTitle")}</h3>
        {view.spend.length === 0 ? (
          <p className="text-tertiary">{t("quotaSpendNone")}</p>
        ) : only !== null ? (
          <p className="text-primary">{t("quotaSpendAll", { name: ownerName(only).name })}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {view.spend.map((row) => (
              <SpendRow
                key={
                  row.owner === null ? "others" : `${row.owner._tag}:${ownerName(row.owner).name}`
                }
                row={row}
                label={
                  row.owner === null
                    ? t("quotaSpendOthers", { count: row.count })
                    : `${ownerName(row.owner).name} · ${ownerName(row.owner).kind}`
                }
              />
            ))}
          </ul>
        )}
      </section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {held ? (
          <Button size="sm" variant="secondary" icon={Play} shortcut="r" onClick={release}>
            {t("quotaRelease")}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            icon={CirclePause}
            shortcut="h"
            disabled={holdUntil === null || heldUntil !== null}
            onClick={holdNow}
          >
            {t("quotaHold", { time: holdUntil === null ? "—" : timeOf(holdUntil, now) })}
          </Button>
        )}
        {top === null || topRoute === null || named.length === 0 ? null : (
          <Button size="sm" variant="ghost" iconEnd={ArrowRight} shortcut="enter" onClick={openTop}>
            {t("quotaOpen", { name: ownerName(top).name })}
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-0.5 text-tertiary">
        {held && heldUntil !== null ? (
          <p>{t("quotaHeld", { time: timeOf(heldUntil, now) })}</p>
        ) : null}
        <p>{t("quotaHoldHelp")}</p>
        <p>{t("quotaCostNote")}</p>
      </div>
    </div>
  )
}

/** One owner (or the others), its share as a bar for the eyes and as a number for everyone. */
const SpendRow = ({ row, label }: { readonly row: SpendShare; readonly label: string }) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const share = f.percent(row.share)
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_8rem_3rem] items-center gap-2">
      <span className="truncate text-primary">{label}</span>
      <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-strong">
        <span
          className="block h-full rounded-full bg-accent"
          style={{ width: `${Math.round(row.share * 100)}%` }}
        />
      </span>
      <span className="text-right text-secondary tabular-nums">
        <span aria-hidden>{share}</span>
        <span className="sr-only">{t("quotaSpendShare", { name: label, share })}</span>
      </span>
    </li>
  )
}

/**
 * "Automatic work held · until 4:10 PM" in the header while what starts alone is held until a time
 * (`automations.pausedUntil`), with Release. Nothing otherwise, nor for the pause of the
 * automations, which the queue says.
 */
export const AutomaticWorkHeld = () => {
  const t = useT(SessionsWebMessages)
  const now = useNow()
  const timeOf = useTimeOf()
  const automations = useAutomations()
  const hold = useHold()
  if (automations === null || automations.paused) return null
  const until = aloneHeldUntil(automations, now)
  if (until === null) return null
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <Badge tone="neutral" icon={CirclePause}>
        {t("quotaHeld", { time: timeOf(until, now) })}
      </Badge>
      <Button size="sm" variant="ghost" onClick={() => void hold(null)}>
        {t("quotaRelease")}
      </Button>
    </span>
  )
}
