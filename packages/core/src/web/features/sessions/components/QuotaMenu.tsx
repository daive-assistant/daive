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
import { ArrowRight, CirclePause, Pause, Play, TimerReset } from "lucide-react"
import { useEffect } from "react"
import { preferencesAtom, setPreferencesAtom } from "../../settings/index.ts"
import { quotaAtom, quotaMenuAtom } from "../data/quota.ts"
import { SessionsWebMessages } from "../messages.ts"
import {
  hiddenLevelOf,
  holdUntilOf,
  levelOf,
  type QuotaLevel,
  shareOf,
  spendRouteOf,
  weekOf,
} from "../model/quotaModel.ts"
import { QuotaGauges, useWindowName } from "./QuotaGauges.tsx"
import { useQuotaReached } from "./QuotaPill.tsx"
import { Ring } from "./Ring.tsx"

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

/** Until when what starts alone is held (`automations.pausedUntil`); `null` while it is not. */
const useHeldUntil = (): number | null => {
  const now = useNow()
  const automations = useAutomations()
  return automations === null || automations.paused ? null : aloneHeldUntil(automations, now)
}

const RING_TONES: Record<QuotaLevel, string> = {
  ok: "text-accent",
  warning: "text-warning-dot",
  critical: "text-danger-dot",
}

/**
 * My Claude quotas as one round button: a ring filled with the week's share, its number inside,
 * and a dot when another window is closer to its limit than the ring says. It opens the menu of
 * Claude's limit (`g u` opens it too), where every window shows. Once the limit is reached, or
 * while automatic work is held, an icon takes the number's place. Its place is kept while the
 * first read comes; nothing when the limits do not apply (an API key).
 */
export const QuotaMenu = ({
  side = "bottom",
  align = "end",
}: {
  readonly side?: "top" | "right" | "bottom" | undefined
  readonly align?: "start" | "end" | undefined
}) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const quota = useAtomValue(quotaAtom)
  const [open, setOpen] = useAtom(quotaMenuAtom)
  const now = useNow()
  const timeOf = useTimeOf()
  const nameOf = useWindowName()
  const reached = useQuotaReached()
  const heldUntil = useHeldUntil()
  const view = AsyncResult.isSuccess(quota) ? quota.value : null
  if (view !== null && view.windows.length === 0) return null
  const week = view === null ? null : weekOf(view.windows)
  const hidden = view === null ? "ok" : hiddenLevelOf(view)
  const forecast = view?.forecast ?? null
  const Icon = reached !== null ? TimerReset : heldUntil !== null ? Pause : null
  // What the ring, its dot and its icon show, in words: the button's name and its tooltip.
  const lines = [
    ...(reached === null ? [] : [t("quotaReached", { time: timeOf(reached.until, now) })]),
    ...(heldUntil === null ? [] : [t("quotaHeld", { time: timeOf(heldUntil, now) })]),
    ...(view?.windows ?? []).map((window) =>
      t("quotaUsed", { window: nameOf(window), share: f.percent(shareOf(window)) }),
    ),
    ...(forecast === null ? [] : [t("quotaForecastPill", { time: timeOf(forecast.at, now) })]),
  ]
  return (
    <Popover
      open={open && view !== null}
      onOpenChange={setOpen}
      side={side}
      align={align}
      focusPanel
      className="w-[440px] max-w-[calc(100vw-16px)] p-3"
      aria-label={t("quotaMenuTitle")}
      trigger={
        <button
          type="button"
          aria-label={[t("quotaMenuTitle"), ...lines].join(". ")}
          title={lines.join("\n")}
          data-testid="quota-ring"
          className="relative flex size-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus data-[state=open]:bg-hover"
        >
          <span
            className={
              reached !== null
                ? "text-danger-dot"
                : RING_TONES[week === null ? "ok" : levelOf(week.utilization)]
            }
          >
            <Ring
              share={reached !== null ? 1 : week === null ? 0 : shareOf(week)}
              thickness={1.25}
              className="size-8"
            />
          </span>
          <span
            aria-hidden
            className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold text-secondary tabular-nums"
          >
            {Icon !== null ? (
              <Icon className={`size-3.5 ${reached !== null ? "text-danger" : ""}`} />
            ) : week === null ? null : (
              Math.round(shareOf(week) * 100)
            )}
          </span>
          {hidden === "ok" || reached !== null ? null : (
            <span
              aria-hidden
              className={`absolute top-0 right-0 size-2.5 rounded-full ring-2 ring-canvas ${
                hidden === "critical" ? "bg-danger-dot" : "bg-warning-dot"
              }`}
            />
          )}
        </button>
      }
    >
      {view === null ? null : <QuotaMenuBody view={view} onDone={() => setOpen(false)} />}
    </Popover>
  )
}

/** The menu: every window, where the pace leads, who spent, and the hold of automatic work. */
const QuotaMenuBody = ({
  view,
  onDone,
}: {
  readonly view: QuotaView
  readonly onDone: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const now = useNow()
  const timeOf = useTimeOf()
  const ownerName = useOwnerName()
  const automations = useAutomations()
  const hold = useHold()
  const forecast = view.forecast
  const resetsAt =
    (view.windows.find((window) => window.kind === "session") ?? view.windows[0])?.resetsAt ?? null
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
      <h2 className="font-semibold text-primary">{t("quotaMenuTitle")}</h2>
      <QuotaGauges windows={view.windows} />
      <div className="flex flex-col gap-1">
        <p className="text-secondary">
          {forecast !== null
            ? t("quotaForecast", {
                window: t(
                  forecast.window === "week" ? "quotaForecastWeek" : "quotaForecastSession",
                ),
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
 * "Automatic work held · until 4:10 PM" while what starts alone is held until a time
 * (`automations.pausedUntil`), with Release. Nothing otherwise, nor for the pause of the
 * automations, which the queue says.
 */
export const AutomaticWorkHeld = () => {
  const t = useT(SessionsWebMessages)
  const now = useNow()
  const timeOf = useTimeOf()
  const hold = useHold()
  const until = useHeldUntil()
  if (until === null) return null
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      <Badge tone="neutral" icon={CirclePause}>
        {t("quotaHeld", { time: timeOf(until, now) })}
      </Badge>
      <Button size="sm" variant="ghost" onClick={() => void hold(null)}>
        {t("quotaRelease")}
      </Button>
    </span>
  )
}
