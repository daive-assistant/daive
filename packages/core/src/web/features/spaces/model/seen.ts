import type { SpaceNews } from "@daive/sdk/contracts"

/** When I last left each space, kept in this browser: what is new when I come back. Pure. */

export type Seen = Readonly<Record<string, number>>

export const SEEN_KEY = "daive.focus.seen"

export const readSeen = (stored: string | null): Seen => {
  try {
    const parsed: unknown = JSON.parse(stored ?? "{}")
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, number] =>
        Number.isFinite(entry[1]),
      ),
    )
  } catch {
    return {}
  }
}

/** Away for less than this, I still have it all in mind. */
const AWAY_MS = 2 * 60_000

/** What happened while I was away, the newest first; nothing when I was not, or not for long. */
export const whileAway = (
  news: ReadonlyArray<SpaceNews>,
  left: number | null,
  back: number,
): ReadonlyArray<SpaceNews> =>
  left === null || back - left < AWAY_MS
    ? []
    : news.filter((one) => one.at > left && one.at <= back)
