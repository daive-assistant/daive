/**
 * How the connection to the server stands, from its heartbeat (`WatchHeartbeat`, a beat every
 * 3 s): `up` while beats come, `down` once the last one is older than `STALE_MS`.
 */
export type ConnectionState = "up" | "down"

/** Two beats missed, and a margin. */
export const STALE_MS = 7000

/** How long it stays down before the banner shows: a quick restart shows nothing. */
export const BANNER_DELAY_MS = 1500

/** How long "Reconnected" stays once the beats come back. */
export const RECONNECTED_MS = 2000

export interface Beats {
  /** When the last beat came (the web's clock), `null` before the first one. */
  readonly lastBeat: number | null
  /** When the app started listening: until a first beat, the connection is judged from then. */
  readonly since: number
  readonly now: number
}

/** The state at `now`. */
export const connectionState = ({ lastBeat, since, now }: Beats): ConnectionState =>
  now - (lastBeat ?? since) > STALE_MS ? "down" : "up"

/** Whether the banner says the connection is lost: down for `BANNER_DELAY_MS` at least. */
export const showsLost = (beats: Beats): boolean =>
  beats.now - (beats.lastBeat ?? beats.since) > STALE_MS + BANNER_DELAY_MS
