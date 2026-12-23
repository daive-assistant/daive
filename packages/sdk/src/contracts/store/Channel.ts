import { Schema } from "effect"
import { Text } from "../values/Text.ts"

/**
 * Where a channel stands: a connection a plugin opens to its service, on which the service says
 * what to read again.
 * - `connecting`: a connection is being opened.
 * - `open`: the service says everything to it, and what it covers is asked for less often.
 * - `shared`: it is open, but another connection takes some of the signals: Daive asks as often as
 *   without it.
 * - `lost`: it fell, or did not open; it is tried again at `nextAt`, later each time.
 * - `limited`: the service asked to wait until `nextAt`.
 * - `refused`: the service refused it. Nothing tries again before a setting or a secret of the
 *   plugin changes, or before I reconnect it.
 * - `notSetUp`: a setting it needs is missing, which is no error; it waits as a refused one.
 */
export const ChannelState = Schema.Literals([
  "connecting",
  "open",
  "shared",
  "lost",
  "refused",
  "limited",
  "notSetUp",
])
export type ChannelState = typeof ChannelState.Type

/** One channel of a plugin, as the sync screens show it. */
export const ChannelStatus = Schema.Struct({
  /** `<plugin>.<channel>` (`channelId`): what `ReconnectChannel` takes. */
  id: Schema.String,
  /** The plugin that opens it. */
  owner: Schema.String,
  /** Its label, as its plugin declared it. */
  label: Text,
  /** The data sources it speaks for, by their names in the plugin's store. */
  sources: Schema.Array(Schema.String),
  state: ChannelState,
  /** Since when it stands so, epoch milliseconds. */
  since: Schema.Number,
  /** When its service last said to read something, on this connection; `null` when it did not yet. */
  lastSignalAt: Schema.NullOr(Schema.Number),
  /** When it is tried again; `null` when nothing is planned, or while it is being tried. */
  nextAt: Schema.NullOr(Schema.Number),
  /** Why it is not open, by reference only: never an address, a token nor what the service said. */
  message: Schema.NullOr(Text),
})
export type ChannelStatus = typeof ChannelStatus.Type

/** The id of the channel `name` of the plugin `owner`. */
export const channelId = (owner: string, name: string): string => `${owner}.${name}`
