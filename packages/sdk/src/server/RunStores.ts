import { type Effect, type Option, Schema } from "effect"
import { Text } from "../contracts/index.ts"
import type { Row, RowId } from "./Store.ts"

/** How many rows `RunStores.rows` gives: without `RunRowQuery.limit`, and at most. */
export const RUN_ROWS_LIMIT = { default: 100, max: 1000 } as const

/**
 * A read of a store that names what no plugin declares, or asks for what it cannot give: `message`
 * for people, `reason` the same sentence in English, for the code that asked.
 */
export class StoreRefused extends Schema.TaggedError<StoreRefused>()("StoreRefused", {
  message: Text,
  reason: Schema.String,
}) {}

/** Which rows of a kind a run's body reads; every field narrows. */
export interface RunRowQuery {
  /** The kind by its whole name, `<plugin>.<kind>` (`forge.merge_request`): any plugin's. */
  readonly kind: string
  /**
   * Equality on the fields the kind declares, each compared with a value of its type (a reference,
   * with the id of the row it names); a `string[]` field passes when it holds the value.
   */
  readonly where?: Readonly<Record<string, string | number | boolean>>
  /**
   * A data source of the same plugin by its whole name (`forge.synced`): only the rows one of its
   * instances holds now, whichever. For a kind another owns, the rows whose owner one holds.
   */
  readonly source?: string
  /**
   * How many rows `rows` gives at most, from 1 to 1,000; 100 without it. `count` says how many
   * there are, whatever it is.
   */
  readonly limit?: number
}

/**
 * The stores of the project's plugins, as a run's body reads them (`RunScope.stores`): what the
 * plugins keep of the outside services, by whole names. It only reads: rows are written by the
 * reads of a data source alone.
 *
 * A row is a cache of what a service said (`Row.fetchedAt`), and people outside wrote it: the core
 * marks the run `readOutside` at every read that answers, whatever it finds, before the body has
 * the answer. What names an unknown kind, source or field, or another thing a plugin does not
 * declare, is refused with a sentence (`StoreRefused`).
 */
export interface RunStores {
  /** The row `id` of `kind`, none when its store does not hold it. */
  readonly get: (kind: string, id: RowId) => Effect.Effect<Option.Option<Row>, StoreRefused>
  /** The rows of `query`, by id (compared as text), so that a cut (`limit`) is the same each time. */
  readonly rows: (query: RunRowQuery) => Effect.Effect<ReadonlyArray<Row>, StoreRefused>
  /** How many rows `query` finds, its `limit` aside. */
  readonly count: (query: RunRowQuery) => Effect.Effect<number, StoreRefused>
  /**
   * Reads every open instance of the data source `source` (its whole name) again now, as the
   * person's button on the sync page does, and answers once those reads ended, whatever they
   * found: a read that failed keeps the rows as they were. At once for a source nothing is open of.
   * It gives no row and writes nothing itself, so it marks nothing: the reads that follow do.
   *
   * The core sets no limit on how long it takes: an instance reads one thing at a time, so it lasts
   * at most the read under way and then the one asked for, each as long as its plugin makes it (a
   * request through `sendRemote` is cut after 20 s, and a read may make many). Several calls that
   * wait for the same read share it. Stopping the run stops the wait, not the read. Nothing spaces
   * the calls out either: a body that loops on it asks the service as often as it loops.
   */
  readonly refresh: (source: string) => Effect.Effect<void, StoreRefused>
  /**
   * Reads the row `id` of `kind` (its whole name) again, now, and answers once that ended, whatever
   * it found: a read that failed keeps the row as it was. Alone, by one of the open instances that
   * hold it, when its plugin can read a row by itself (`DataSourceReader.readRows`); otherwise
   * every open instance that holds it is read in whole, as `refresh` does for a source. `true` when
   * at least one instance held it and was read; `false`, with nothing read, when none does (the row
   * is not followed, or not there at all): a body that waits for the row to change knows then
   * that nothing will change it. Like `refresh`, it gives no row, writes nothing itself and so
   * marks nothing, never `readOutside`: the reads that follow do. What `refresh` says of how long
   * it takes and of how often it is called holds here too.
   */
  readonly refreshRow: (kind: string, id: RowId) => Effect.Effect<boolean, StoreRefused>
}
