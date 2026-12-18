import type { QuotaKind, QuotaWindow, TurnPause } from "@daive/sdk/contracts"

/**
 * A turn Claude Code refused for want of quota waits for the limit to reset instead of failing.
 * Pure: `SessionsLive` keeps the pause and feeds these functions what happened.
 */

/** What a refusal tells: the `TurnRefused` of the port, which this layer does not import. */
export interface Refusal {
  readonly window: QuotaKind
  readonly model: string | null
  /** Epoch ms; `null` when Claude Code gave no time, or not one. */
  readonly resetsAt: number | null
}

/** A time of the event further than this is not believed: the windows tell instead. */
const EVENT_AT_MOST_MS = 8 * 24 * 3_600_000

/** A refusal with no time to go on, once the announced one passed: asked again in five minutes. */
const AGAIN_MS = 5 * 60_000

/** Refusals in a row past the announced reset a turn bears before it fails. */
export const REFUSALS_AT_MOST = 3

/** How often the paused turns are looked at, and how long past the reset one resumes. */
export const PAUSE_EVERY_MS = 30_000
export const PAUSE_MARGIN_MS = 60_000
/** Paused turns resumed at one pass: a dozen at once would fill the new window. */
export const RESUME_AT_MOST = 3
/**
 * After a start, how long nothing paused resumes: the time the runs' plugins have to follow their
 * runs again (the runs' `REATTACH_WAIT`), so that none misses the end of its turn.
 */
export const RESUME_AFTER_START_MS = 60_000

/** A reset time as Claude Code tells it: below 1e12 it is seconds. Not finite or ≤ 0: `null`. */
export const resetTimeOf = (raw: number | undefined): number | null => {
  if (raw === undefined || !Number.isFinite(raw) || raw <= 0) return null
  return raw < 1e12 ? raw * 1000 : raw
}

/** The latest reset among the windows at 100 % or more, still to come; `null` when none. */
export const fullUntil = (windows: ReadonlyArray<QuotaWindow>, now: number): number | null => {
  let latest: number | null = null
  for (const window of windows) {
    if (window.utilization < 100 || window.resetsAt === null || window.resetsAt <= now) continue
    if (latest === null || window.resetsAt > latest) latest = window.resetsAt
  }
  return latest
}

/** The time the event gives, if it is to come and within 8 days. */
export const eventResetOf = (refused: Refusal, now: number): number | null =>
  refused.resetsAt !== null && refused.resetsAt > now && refused.resetsAt <= now + EVENT_AT_MOST_MS
    ? refused.resetsAt
    : null

export type AfterRefusal =
  | { readonly _tag: "Pause"; readonly pause: TurnPause }
  | { readonly _tag: "Fail"; readonly why: "unknownReset" | "stillRefused" }

/**
 * What a refusal makes of the turn. The candidate time is the event's if it is to come and within
 * 8 days, else the latest reset of the full windows. `previous`: the pause the turn was in.
 */
export const afterRefusal = (
  refused: Refusal,
  windows: ReadonlyArray<QuotaWindow>,
  previous: TurnPause | null,
  now: number,
): AfterRefusal => {
  const candidate = eventResetOf(refused, now) ?? fullUntil(windows, now)
  if (previous === null) {
    if (candidate === null) return { _tag: "Fail", why: "unknownReset" }
    return {
      _tag: "Pause",
      pause: {
        window: refused.window,
        model: refused.model,
        since: now,
        until: candidate,
        refusals: 1,
      },
    }
  }
  // Before the announced reset (Try now, a task of the background): not a try that failed.
  if (now < previous.until) {
    return {
      _tag: "Pause",
      pause: {
        window: refused.window,
        model: refused.model,
        since: previous.since,
        until: candidate ?? previous.until,
        refusals: previous.refusals,
      },
    }
  }
  const refusals = previous.refusals + 1
  if (refusals > REFUSALS_AT_MOST) return { _tag: "Fail", why: "stillRefused" }
  return {
    _tag: "Pause",
    pause: {
      window: refused.window,
      model: refused.model,
      since: previous.since,
      until: candidate ?? now + AGAIN_MS,
      refusals,
    },
  }
}

/** Whether two pauses are the same wait: nothing moved it since. */
export const samePause = (a: TurnPause | null | undefined, b: TurnPause | null | undefined) =>
  a === b ||
  (a !== null &&
    a !== undefined &&
    b !== null &&
    b !== undefined &&
    a.since === b.since &&
    a.until === b.until &&
    a.refusals === b.refusals &&
    a.window === b.window &&
    a.model === b.model)

/** Due (`until + margin ≤ now`), mine first, then the oldest pause, `atMost` of them. */
export const dueToResume = (
  paused: ReadonlyArray<{ readonly id: string; readonly mine: boolean; readonly pause: TurnPause }>,
  now: number,
  margin: number,
  atMost: number,
): ReadonlyArray<string> =>
  paused
    .filter(({ pause }) => pause.until + margin <= now)
    .toSorted((a, b) => (a.mine === b.mine ? a.pause.since - b.pause.since : a.mine ? -1 : 1))
    .slice(0, Math.max(0, atMost))
    .map(({ id }) => id)
