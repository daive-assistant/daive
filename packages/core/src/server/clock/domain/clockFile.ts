import { Span } from "@daive/sdk/contracts"
import { Schema } from "effect"

export const CLOCK_FILE_NAME = "clock.json"
export const CLOCK_FILE_VERSION = 2

/**
 * `clock.json` v2: the last due time each alarm rang for (an alarm belongs to its owner, which sets
 * it again when the server starts), and when Daive ran (`presence`, the oldest first).
 */
export const ClockFile = Schema.Struct({
  version: Schema.Literal(CLOCK_FILE_VERSION),
  last: Schema.Record(Schema.String, Schema.Number),
  presence: Schema.Array(Span),
})
export type ClockFile = typeof ClockFile.Type

/** v1 (`last` alone) to v2: nothing was measured of when Daive ran. */
export const clockFileV1toV2 = (json: unknown): unknown => ({
  ...(json as Record<string, unknown>),
  version: 2,
  presence: [],
})

/** How `clock.json` is opened through `Home.file`. */
export const CLOCK_FILE_SPEC = {
  schema: ClockFile,
  version: CLOCK_FILE_VERSION,
  migrations: { 1: clockFileV1toV2 },
  empty: { version: CLOCK_FILE_VERSION, last: {}, presence: [] },
} as const

/** `last` as the file keeps it. Pure. */
export const lastRecordOf = (last: ReadonlyMap<string, number>): Readonly<Record<string, number>> =>
  Object.fromEntries([...last.entries()].sort(([a], [b]) => a.localeCompare(b)))

/** The zone a link of `/etc/localtime` names (`…/zoneinfo/Europe/Paris`), `null` when none. Pure. */
export const zoneOfLink = (target: string): string | null => {
  const at = target.indexOf("zoneinfo/")
  if (at === -1) return null
  const zone = target.slice(at + "zoneinfo/".length)
  return zone === "" ? null : zone
}
