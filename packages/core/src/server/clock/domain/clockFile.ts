import { Schema } from "effect"

export const CLOCK_FILE_NAME = "clock.json"
export const CLOCK_FILE_VERSION = 1

/**
 * `clock.json` v1: the last due time each alarm rang for, and nothing else. An alarm belongs to its
 * owner, which sets it again when the server starts.
 */
export const ClockFile = Schema.Struct({
  version: Schema.Literal(CLOCK_FILE_VERSION),
  last: Schema.Record(Schema.String, Schema.Number),
})
export type ClockFile = typeof ClockFile.Type

/** How `clock.json` is opened through `Home.file`. */
export const CLOCK_FILE_SPEC = {
  schema: ClockFile,
  version: CLOCK_FILE_VERSION,
  empty: { version: CLOCK_FILE_VERSION, last: {} },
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
