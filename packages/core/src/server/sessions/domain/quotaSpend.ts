import {
  type QuotaReading,
  type SpendOwner,
  type SpendShare,
  spendOwnerKey,
} from "@daive/sdk/contracts"

/** What Daive spent is told over this long, and kept no longer. */
export const SPEND_WITHIN_MS = 30 * 60_000
/** The owners named one by one; the others make one row. */
export const SPEND_NAMED = 2
/** The window rose by this many points or more while Daive spent nothing: it is used elsewhere. */
export const OUTSIDE_RISE_AT_LEAST = 2

/** What one turn of a session cost, as Claude Code estimates it, and who it is for. */
export interface Spend {
  readonly owner: SpendOwner
  /** Dollars, more than zero. */
  readonly usd: number
  /** Epoch ms. */
  readonly at: number
}

/** The spends of the last `SPEND_WITHIN_MS` at `now`. */
export const recentSpends = (spends: ReadonlyArray<Spend>, now: number): ReadonlyArray<Spend> =>
  spends.filter((spend) => spend.at <= now && now - spend.at <= SPEND_WITHIN_MS)

/**
 * Who spent what Daive spent of Claude in the last `SPEND_WITHIN_MS`, as shares of it: the top
 * `SPEND_NAMED` owners, then one row for the others (`owner: null`, `count` of them). Nothing
 * spent: no row. Shares of Claude Code's cost estimate, the one measure Daive has per session.
 */
export const spendOf = (spends: ReadonlyArray<Spend>, now: number): ReadonlyArray<SpendShare> => {
  const byOwner = new Map<string, { owner: SpendOwner; usd: number }>()
  let total = 0
  for (const spend of recentSpends(spends, now)) {
    if (!(spend.usd > 0)) continue
    total += spend.usd
    const key = spendOwnerKey(spend.owner)
    const known = byOwner.get(key)
    // The latest name wins: a session renamed is shown by its new title.
    byOwner.set(key, { owner: spend.owner, usd: (known?.usd ?? 0) + spend.usd })
  }
  if (total <= 0) return []
  const ranked = [...byOwner.values()].sort(
    (a, b) => b.usd - a.usd || spendOwnerKey(a.owner).localeCompare(spendOwnerKey(b.owner)),
  )
  const named = ranked.slice(0, SPEND_NAMED)
  const others = ranked.slice(SPEND_NAMED)
  const rows: Array<SpendShare> = named.map((one) => ({
    owner: one.owner,
    count: 1,
    share: one.usd / total,
  }))
  if (others.length > 0) {
    const usd = others.reduce((sum, one) => sum + one.usd, 0)
    rows.push({ owner: null, count: others.length, share: usd / total })
  }
  return rows
}

/**
 * Whether the plan is used elsewhere: the session's window rose by `OUTSIDE_RISE_AT_LEAST` points
 * or more over the last `SPEND_WITHIN_MS` (the same window, not reset meanwhile), while Daive spent
 * nothing.
 */
export const outsideOf = (
  readings: ReadonlyArray<QuotaReading>,
  spends: ReadonlyArray<Spend>,
  now: number,
): boolean => {
  if (recentSpends(spends, now).some((spend) => spend.usd > 0)) return false
  const points = readings
    .filter((reading) => reading.readAt <= now && now - reading.readAt <= SPEND_WITHIN_MS)
    .flatMap((reading) => {
      const session = reading.windows.find((one) => one.kind === "session")
      return session === undefined ? [] : [{ at: reading.readAt, window: session }]
    })
    .sort((a, b) => a.at - b.at)
  const first = points[0]
  const last = points.at(-1)
  if (first === undefined || last === undefined || first === last) return false
  const [from, to] = [first.window.resetsAt, last.window.resetsAt]
  // Reset meanwhile: the rise says nothing. `/usage` says the time to the minute.
  if (from === null || to === null ? from !== to : Math.abs(to - from) > 2 * 60_000) return false
  return last.window.utilization - first.window.utilization >= OUTSIDE_RISE_AT_LEAST
}
