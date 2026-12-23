import { Schema } from "effect"
import { Text } from "../values/Text.ts"

/**
 * How the reads of one instance of a data source go:
 * - `idle`: opened, not read yet.
 * - `reading`: a read is under way.
 * - `ok`: its last read succeeded.
 * - `limited`: the service limits its requests and said when to come back (`nextAt`): not a failure,
 *   nothing since when, and what it held stays.
 * - `failing`: its last read failed; it is tried again, later each time.
 */
export const DataSourceState = Schema.Literals(["idle", "reading", "ok", "limited", "failing"])
export type DataSourceState = typeof DataSourceState.Type

/**
 * One instance of a data source a plugin reads on a cadence, as the sync screens show it: "read
 * 2 min ago", "failing since 10:42". A source has one instance per `key` its plugin opened.
 */
export const DataSourceStatus = Schema.Struct({
  /** `<plugin>.<source>:<key>` (`dataSourceId`): what `RefreshDataSource` takes. */
  id: Schema.String,
  /** The plugin that reads it. */
  owner: Schema.String,
  /** The source's name in its plugin's store. */
  source: Schema.String,
  /** The instance among those of its source. */
  key: Schema.String,
  /** The source's label, as its plugin declared it. */
  label: Text,
  state: DataSourceState,
  /** When its last successful read ended, epoch milliseconds. */
  readAt: Schema.NullOr(Schema.Number),
  /** Since when it fails, when it does. */
  failingSince: Schema.NullOr(Schema.Number),
  /** Why the last read failed, by reference only: never an address, a header or an answer. */
  message: Schema.NullOr(Text),
  /** When it reads next, `null` while it reads. */
  nextAt: Schema.NullOr(Schema.Number),
  /**
   * How many rows of its source's first kind it holds: what it is about (merge requests), not the
   * rows of its other kinds they name (projects, people), nor those they own.
   */
  rows: Schema.Number,
  /**
   * A channel speaks for it (`ChannelStatus`), is open and alone, and it was read since, and well:
   * its service says what changes, and it is asked for less often.
   */
  live: Schema.Boolean,
})
export type DataSourceStatus = typeof DataSourceStatus.Type

/** The id of the instance `key` of the source `source` of the plugin `owner`. */
export const dataSourceId = (owner: string, source: string, key: string): string =>
  `${owner}.${source}:${key}`

/**
 * Where an open page of Daive stands: shown, hidden, or leaving. A page shown makes the sources
 * read at their own pace; pages open but hidden, slower; none, slower still.
 */
export const Presence = Schema.Literals(["visible", "hidden", "away"])
export type Presence = typeof Presence.Type

/** What a plugin's store holds now: a cache, which Daive rebuilds from the sources. */
export const StoreInfo = Schema.Struct({
  /** The plugin whose store it is. */
  owner: Schema.String,
  /** Its kinds, in the order it declared them, each with how many rows are held. */
  kinds: Schema.Array(Schema.Struct({ kind: Schema.String, rows: Schema.Number })),
  /** The size of what it holds, in bytes. */
  bytes: Schema.Number,
})
export type StoreInfo = typeof StoreInfo.Type
