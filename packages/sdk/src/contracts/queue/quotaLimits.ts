import type { QuotaWindow } from "../sessions/Quota.ts"
import type { QuotaYield } from "./Queue.ts"

/** A reading of the quota older than this says nothing: the gate holds nothing on it. */
export const QUOTA_FRESH_MS = 10 * 60_000

/** The windows of my Claude plan as last read, and when. */
export interface QuotaReading {
  readonly windows: ReadonlyArray<QuotaWindow>
  /** Epoch ms. */
  readonly readAt: number
}

/**
 * What the quota says to the queue's gate: until when Claude's limit is reached (`quotaUntil`), and
 * whether what starts alone leaves the room to my work (`quotaYield`).
 *
 * - Reached: the latest reset among the real pauses (`reached`: the sessions whose turn waits) and
 *   the windows at 100 % in a fresh reading.
 * - Yielding: a window (never a model's) at `yieldAt` percent or more, below 100 (that one is
 *   reached), its reset still to come; the one that resets last, so that the hold lasts as long
 *   as the room is missing. `yieldAt` at 100 never yields.
 * - A reading absent or older than `QUOTA_FRESH_MS`, a window without a reset or one already
 *   reset, a model's window: nothing is held on it, and everything starts as it did.
 */
export const quotaLimitsOf = (
  reading: QuotaReading | null,
  reached: { readonly until: number } | null,
  yieldAt: number,
  now: number,
): { readonly quotaUntil: number | null; readonly quotaYield: QuotaYield | null } => {
  const windows = reading !== null && now - reading.readAt <= QUOTA_FRESH_MS ? reading.windows : []
  let quotaUntil: number | null = reached !== null && reached.until > now ? reached.until : null
  let quotaYield: QuotaYield | null = null
  for (const window of windows) {
    if (window.kind === "model" || window.resetsAt === null || window.resetsAt <= now) continue
    if (window.utilization >= 100) {
      if (quotaUntil === null || window.resetsAt > quotaUntil) quotaUntil = window.resetsAt
    } else if (
      yieldAt < 100 &&
      window.utilization >= yieldAt &&
      (quotaYield === null || window.resetsAt > quotaYield.until)
    ) {
      quotaYield = {
        until: window.resetsAt,
        window: window.kind,
        utilization: window.utilization,
      }
    }
  }
  return { quotaUntil, quotaYield }
}
