import type { QuotaWindow } from "@daive/sdk/contracts"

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

/** How long until the window starts again from `now`, never below zero; `null` when unknown. */
export const untilReset = (window: QuotaWindow, now: number): number | null =>
  window.resetsAt === null ? null : Math.max(0, window.resetsAt - now)
