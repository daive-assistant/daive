import { Effect } from "effect"

/**
 * The machine's time zone, as the platform's `Intl` says it (what the core's clock also falls back
 * to), `UTC` at worst. Never `process.env`. A schedule's moments are checked in it.
 */
export const localZone: Effect.Effect<string> = Effect.sync(() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
})
