import type { QuotaView, QuotaWindow, SpendOwner } from "@daive/sdk/contracts"

/** From this share of a window, its bar warns; from the next, it alerts. */
const WARNING = 70
const CRITICAL = 90

export type QuotaLevel = "ok" | "warning" | "critical"

/** How close a window used to `utilization` (0 to 100) is to its limit. */
export const levelOf = (utilization: number): QuotaLevel =>
  utilization >= CRITICAL ? "critical" : utilization >= WARNING ? "warning" : "ok"

/** The share used, clamped to 0..1, as the bar and the percentage show it. */
export const shareOf = (window: QuotaWindow) => Math.min(1, Math.max(0, window.utilization / 100))

/** What tells two windows apart, for a key. */
export const keyOf = (window: QuotaWindow) => `${window.kind}:${window.model ?? ""}`

/** The window the ring shows: the week's, else the first one read; `null` when there is none. */
export const weekOf = (windows: ReadonlyArray<QuotaWindow>): QuotaWindow | null =>
  windows.find((window) => window.kind === "week") ?? windows[0] ?? null

const LEVELS: ReadonlyArray<QuotaLevel> = ["ok", "warning", "critical"]

/**
 * What the ring alone would hide: how close the windows it does not show are to their limit, at
 * least a warning when the pace fills one before it resets. `ok` when the ring says it all.
 */
export const hiddenLevelOf = (view: Pick<QuotaView, "windows" | "forecast">): QuotaLevel => {
  const shown = weekOf(view.windows)
  const others = view.windows
    .filter((window) => window !== shown)
    .map((window) => LEVELS.indexOf(levelOf(window.utilization)))
  const level = Math.max(view.forecast === null ? 0 : 1, ...others)
  const said = shown === null ? 0 : LEVELS.indexOf(levelOf(shown.utilization))
  return level > said ? (LEVELS[level] ?? "ok") : "ok"
}

/** How long until the window starts again from `now`, never below zero; `null` when unknown. */
export const untilReset = (window: QuotaWindow, now: number): number | null =>
  window.resetsAt === null ? null : Math.max(0, window.resetsAt - now)

/** Where the menu of Claude's limit leads from an owner of what Daive spent; `null`: nowhere. */
export const spendRouteOf = (owner: SpendOwner): string | null => {
  switch (owner._tag) {
    case "Mine":
      return `/sessions/${encodeURIComponent(owner.session)}`
    case "MyRun":
      return `/runs/${encodeURIComponent(owner.run)}`
    case "Rule":
      return `/automations?rule=${encodeURIComponent(owner.rule)}`
    case "Plugin":
      return null
  }
}

/**
 * Until when "Hold automatic work" holds what starts alone: the reset of the window the forecast
 * names, else the session's, still to come; `null` when no reset is known.
 */
export const holdUntilOf = (view: QuotaView, now: number): number | null => {
  if (view.forecast !== null && view.forecast.resetsAt > now) return view.forecast.resetsAt
  const session = view.windows.find((window) => window.kind === "session")
  const resetsAt = session?.resetsAt ?? null
  return resetsAt !== null && resetsAt > now ? resetsAt : null
}
