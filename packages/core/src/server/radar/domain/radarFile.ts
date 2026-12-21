import { Told } from "@daive/sdk/contracts"
import { Schema } from "effect"

export const RADAR_FILE_NAME = "radar.json"
export const RADAR_FILE_VERSION = 1

/**
 * `radar.json` v1: the collisions shown, by id, with when they started and whether I told both.
 * Losing it costs a start time and a "told", nothing else.
 */
export const RadarFile = Schema.Struct({
  version: Schema.Literal(RADAR_FILE_VERSION),
  collisions: Schema.Array(
    Schema.Struct({ id: Schema.String, since: Schema.Number, told: Schema.NullOr(Told) }),
  ),
})
export type RadarFile = typeof RadarFile.Type

export const EMPTY_RADAR_FILE: RadarFile = { version: RADAR_FILE_VERSION, collisions: [] }

/** How `radar.json` is opened through `Home.file`. */
export const RADAR_FILE_SPEC = {
  schema: RadarFile,
  version: RADAR_FILE_VERSION,
  empty: EMPTY_RADAR_FILE,
  mode: 0o600,
} as const
