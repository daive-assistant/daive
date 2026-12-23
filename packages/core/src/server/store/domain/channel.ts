import type { ChannelState } from "@daive/sdk/contracts"

/** How often an instance a channel speaks for is still read: the net under a signal that was lost. */
export const CHANNEL_EVERY_MS = 10 * 60_000

/** How long a connection may take to say that it works. */
export const OPENING_MS = 30_000

/** The wait after a first failure, doubled after each one that follows. */
export const RETRY_FIRST_MS = 1_000

/** The longest wait between two tries. */
export const RETRY_LAST_MS = 5 * 60_000

/** Open for this long, a connection worked: the failures before it no longer count. */
export const STEADY_MS = 60_000

/** That many ends within `STEADY_MS` count as failures, though each was asked for. */
export const ENDS_MAX = 5

/** What the tries of a channel left behind: what spaces the next one. */
export interface Tries {
  /** The failures in a row, since a connection last held for `STEADY_MS`. */
  readonly failures: number
  /** When its latest connections ended without a failure. */
  readonly ends: ReadonlyArray<number>
}

/** A channel never tried, or tried again on a new footing. */
export const NO_TRIES: Tries = { failures: 0, ends: [] }

/** How a connection ended: as the service asked, or on a failure. */
export type Ending =
  | { readonly _tag: "Ended" }
  | {
      readonly _tag: "Failed"
      readonly reason: "lost" | "refused" | "limited" | "notSetUp"
      readonly retryAfterMs?: number | undefined
    }

/** What a channel does once its connection ended. */
export type Next =
  /** Opens another at once. */
  | { readonly _tag: "Now" }
  /** Opens another at `at`, and stands as `state` meanwhile. */
  | { readonly _tag: "At"; readonly at: number; readonly state: "lost" | "limited" }
  /** Tries no more until it is told to (`reopens`). */
  | { readonly _tag: "Held"; readonly state: "refused" | "notSetUp" }

/**
 * The wait after `failures` failures in a row: doubled from a second to 5 minutes, and shortened by
 * a fifth at most by `chance` (0 to 1), so that what fell together does not come back together.
 */
export const retryAfter = (failures: number, chance: number): number => {
  const doubled = Math.min(RETRY_LAST_MS, RETRY_FIRST_MS * 2 ** Math.min(failures - 1, 30))
  return Math.round(doubled * (1 - 0.2 * chance))
}

/**
 * What a channel does next, its connection having ended at `at`, open since `openedAt` (`null` when
 * it never opened), and what that leaves behind. Pure.
 *
 * An end the service asked for is no failure, and another connection opens at once; but a service
 * that ends them all (`ENDS_MAX` within a minute, or one more while they already fail) is let
 * breathe as after a failure.
 */
export const afterEnding = (
  tries: Tries,
  ending: Ending,
  when: { readonly openedAt: number | null; readonly at: number; readonly chance: number },
): { readonly tries: Tries; readonly next: Next } => {
  const { openedAt, at, chance } = when
  const steady = openedAt !== null && at - openedAt >= STEADY_MS
  const before = steady ? 0 : tries.failures
  const ends = tries.ends.filter((end) => at - end < STEADY_MS)
  const failed = (state: "lost" | "limited", after: ReadonlyArray<number>) => ({
    tries: { failures: before + 1, ends: after },
    next: { _tag: "At" as const, at: at + retryAfter(before + 1, chance), state },
  })

  if (ending._tag === "Ended") {
    const now = [...ends, at]
    return now.length >= ENDS_MAX || before > 0
      ? failed("lost", now)
      : { tries: { failures: 0, ends: now }, next: { _tag: "Now" } }
  }
  switch (ending.reason) {
    case "refused":
    case "notSetUp":
      return { tries: NO_TRIES, next: { _tag: "Held", state: ending.reason } }
    case "limited":
      // The service gave an hour: nothing doubles, and nobody comes before.
      return ending.retryAfterMs === undefined
        ? failed("limited", ends)
        : {
            tries: { failures: before, ends },
            next: { _tag: "At", at: at + ending.retryAfterMs, state: "limited" },
          }
    case "lost":
      return failed("lost", ends)
  }
}

/** Why a channel may be opened again before its hour. */
export type Reopening =
  /** I asked for it. */
  | "asked"
  /** A setting or a secret of its plugin changed. */
  | "changed"
  /** The machine slept: a connection that died meanwhile does not always say so. */
  | "slept"

/**
 * Whether a channel that stands as `state`, next tried at `nextAt`, is closed and opened again now.
 * A sleep changes nothing to what the service refused, nor to the hour it gave. Pure.
 */
export const reopens = (
  why: Reopening,
  channel: { readonly state: ChannelState; readonly nextAt: number | null },
  now: number,
): boolean => {
  if (why !== "slept") return true
  if (channel.state === "refused" || channel.state === "notSetUp") return false
  return channel.state !== "limited" || channel.nextAt === null || channel.nextAt <= now
}
