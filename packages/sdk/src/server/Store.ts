import { Context, type Effect, type Option, Schema, type Scope, type Stream } from "effect"
import { type DataSourceStatus, Text } from "../contracts/index.ts"

/**
 * A plugin's store: what it reads of an outside service, kept by the core so that a page opens at
 * once, a restart tells nothing twice and a change is told once.
 *
 * The plugin declares it as data (`defineStore`, for `defineServerPlugin(plugin, { store })`): its
 * kinds of rows, and the data sources that read them. A row is one JSON object, which the plugin
 * decodes with its own schemas; the declaration only names the properties the store itself reads.
 * The reading is code: the plugin's layer gives each source its reader (`Store.source`) and opens
 * its instances with their parameters.
 *
 * The store is a cache, never the truth: nothing in it is migrated. A declaration that changed
 * (a kind, a field, an index, `version`) empties it, and every source reads again in full, telling
 * nobody. Every text of a row goes through the `Redactor` before it is kept.
 *
 * Kinds and sources are named as the plugin declared them, never with its id: the core adds it
 * where a name leaves the plugin (`EntityRef.kind`, `DataSourceStatus.id`). A name that is not
 * declared dies: a bug of the plugin.
 */

/** What may name a kind or a data source: lower case, digits and `_`, 40 characters at most. */
export const STORE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/

/** What may name a field of a kind or a value read on demand: as a property is written. */
export const STORE_FIELD_PATTERN = /^[a-z][A-Za-z0-9_]{0,39}$/

/** A property the store reads as it is: one value, or a list of texts (labels). */
export const ScalarField = Schema.Literals(["string", "number", "boolean", "string[]"])
export type ScalarField = typeof ScalarField.Type

/**
 * A property that holds the id of a row of another kind (`ref`). With `owner`, that row owns this
 * one: see `KindSpec`.
 */
export const RefField = Schema.Struct({
  ref: Schema.String,
  owner: Schema.optionalKey(Schema.Literal(true)),
})
export type RefField = typeof RefField.Type

/** A reference to the kind `kind` of the same store; `{ owner: true }` when that kind owns this one. */
export const ref = (kind: string, options?: { readonly owner: true }): RefField =>
  options?.owner === true ? { ref: kind, owner: true } : { ref: kind }

/**
 * A kind of row.
 *
 * A kind with an `owner` reference is owned: its rows are given under the row that owns them
 * (`BatchRow.children`), belong to the sources that hold their owner, and are deleted with it.
 * One level only: a kind has one owner at most, and an owner is not owned.
 */
export const KindSpec = Schema.Struct({
  /** What its ids are at the source. Kept and compared as text. */
  id: Schema.Literals(["string", "number"]),
  /**
   * The top-level properties of a row the store may read (equality, index, reference). A row may
   * hold more: the rest is the plugin's own, kept as it is.
   */
  fields: Schema.Record(Schema.String, Schema.Union([ScalarField, RefField])),
  /** The fields a query is often narrowed by (`RowQuery.where`): each is indexed. */
  indexes: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * Values read on demand for one row and kept until the row changes (`Store.lazy`): what is too
   * costly to read for every row (a merge request's commits). Not fields: a name of their own.
   */
  lazy: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type KindSpec = typeof KindSpec.Type

/**
 * A data source: one way of reading rows from the outside service, on a cadence. Its `kinds` are
 * the kinds it gives at the top of a batch, those a full read replaces; the kinds they own come
 * with them. The first is what it is about: the sync screens count an instance's rows of it. Its parameters are not declared: each instance is opened with its own
 * (`DataSourceHandle.open`).
 */
export const DataSourceSpec = Schema.Struct({
  /** Its name on the sync screens. */
  label: Text,
  kinds: Schema.Array(Schema.String),
})
export type DataSourceSpec = typeof DataSourceSpec.Type

/** What a plugin declares of its store, by local names. */
export const StoreSpec = Schema.Struct({
  /**
   * To raise when rows are written another way than before though no kind changed: what the
   * store holds is dropped and read again, as for any other change of the declaration.
   */
  version: Schema.optionalKey(Schema.Number),
  kinds: Schema.Record(Schema.String, KindSpec),
  sources: Schema.Record(Schema.String, DataSourceSpec),
})
export type StoreSpec = typeof StoreSpec.Type

/**
 * The store of a plugin, for `defineServerPlugin(plugin, { store })`.
 *
 * ```ts
 * export const FORGE_STORE = defineStore({
 *   kinds: {
 *     project: { id: "number", fields: { path: "string" }, indexes: ["path"] },
 *     merge_request: {
 *       id: "string",
 *       fields: { project: ref("project"), state: "string", labels: "string[]" },
 *       indexes: ["project"],
 *       lazy: ["commits"],
 *     },
 *     pipeline: {
 *       id: "number",
 *       fields: { mergeRequest: ref("merge_request", { owner: true }), status: "string" },
 *     },
 *   },
 *   sources: {
 *     mine: { label: ForgeMessages.text("source.mine"), kinds: ["merge_request", "project"] },
 *   },
 * })
 * ```
 */
export const defineStore = <const S extends StoreSpec>(spec: S): S => spec

/** The id of a row at its source, as its kind declares it. */
export type RowId = string | number

/** A row as the store holds it. */
export interface Row {
  readonly id: RowId
  /** What its reader gave, scrubbed; an owned row's owner field holds its owner's id. */
  readonly data: Readonly<Record<string, unknown>>
  /** When a read last gave it or kept it, epoch milliseconds. */
  readonly fetchedAt: number
}

/**
 * A row of a batch: read again (`data`, plain JSON), or `kept`, which says "unchanged since you
 * read it" and only moves its `fetchedAt`. Only a row the instance holds (`ReadContext.known`) may
 * be kept, and it keeps what it owns.
 *
 * `children` gives the rows it owns, by kind: those of a kind named there replace the ones it had
 * of that kind (an empty list removes them); a kind not named keeps its rows. The store writes a
 * child's owner field itself, from the row it is given under.
 */
export type BatchRow =
  | {
      readonly id: RowId
      readonly data: Readonly<Record<string, unknown>>
      readonly children?: Readonly<Record<string, ReadonlyArray<BatchRow>>>
    }
  | { readonly id: RowId; readonly kept: true }

/** What one read of an instance gives. Owned kinds come under their owners, never in `rows`. */
export interface Batch {
  /**
   * A full read lists every row the instance still has, the kept ones too: the rows of the
   * source's kinds that it held and that are not in the batch leave it. A partial read only adds
   * and changes, and names what left in `gone`.
   */
  readonly full: boolean
  /** By kind. */
  readonly rows: Readonly<Record<string, ReadonlyArray<BatchRow>>>
  /** A partial read's departures, by kind. */
  readonly gone?: Readonly<Record<string, ReadonlyArray<RowId>>>
}

/** What a read knows besides its parameters. */
export interface ReadContext {
  /** The instance being read. */
  readonly key: string
  /**
   * No read of this instance has succeeded yet: it is new, its parameters changed, or the store
   * was emptied. What this read finds is where things stand, not news: tell nobody.
   */
  readonly first: boolean
  /** Someone asked for this read (`refresh`, the person's button), not the cadence. */
  readonly asked: boolean
  /**
   * The rows the instance holds now, of a kind: to decide what to keep. For an owned kind, the
   * rows its members own.
   */
  readonly known: (kind: string) => Effect.Effect<ReadonlyArray<Row>>
}

/** What a write changed for one kind, in an instance. */
export interface KindChanges {
  /**
   * New to the instance. A row another instance already holds is never rewritten by an instance
   * it is new to (on its first read, or one that just found it): that instance joins the row as
   * the store holds it, and it is here as such. What the read found different is left for the
   * holder's next read to write and tell (`changed`), so a change is never swallowed by an
   * instance that tells nothing of it.
   */
  readonly added: ReadonlyArray<Row>
  /**
   * Held before, and different now. A row that was only kept or read again as it was is not here:
   * a change is told once, to the instance whose read wrote it. Another instance that holds the
   * same row reads it as it is by then, and is told nothing.
   */
  readonly changed: ReadonlyArray<{ readonly before: Row; readonly after: Row }>
  /** Left the instance; `deleted` when no other instance holds it any more, so it left the store. */
  readonly gone: ReadonlyArray<{ readonly row: Row; readonly deleted: boolean }>
}

/** A batch once written: what it changed, for the instance that read it. */
export interface Applied<P> {
  readonly source: string
  readonly key: string
  readonly params: P
  /** `ReadContext.first` of the read. */
  readonly first: boolean
  /** `Batch.full` of the read. */
  readonly full: boolean
  /** By kind, the owned kinds too; a kind nothing changed in has three empty lists or is absent. */
  readonly kinds: Readonly<Record<string, KindChanges>>
  /**
   * Whether the row `id` of `kind` is the plugin's own doing (`DataSourceHandle.writing`): what
   * changed on it is not news, and the plugin sends no notice about it. The core marks the
   * events `Journal.append` records about it meanwhile (`scope.byDaive`) on its own. Only the
   * rows named to `writing` are: what they own is the plugin's to relate.
   */
  readonly mine: (kind: string, id: RowId) => boolean
}

/**
 * A read that failed, in a sentence for the sync screens: by reference only, never an address, a
 * header or what the service answered. `transport`: the network or the service's own limits
 * failed, not the reading, which the plugin may say where it shows the failure (a page's
 * "unreachable"). The store backs off from it as from any other failure.
 */
export class SourceFailed extends Schema.TaggedError<SourceFailed>()("SourceFailed", {
  message: Text,
  transport: Schema.Boolean,
  /** The service asked to wait this long (`Retry-After`), in milliseconds: it limits, it did not fail. */
  retryAfterMs: Schema.optionalKey(Schema.Number),
}) {}

/** How a data source is read: the code beside its declaration. */
export interface DataSourceReader<P> {
  /** Reads the instance of parameters `params`. A failure keeps what the store holds. */
  readonly read: (params: P, context: ReadContext) => Effect.Effect<Batch, SourceFailed>
  /**
   * Called once the batch is written, in the order of the reads and one at a time: where a plugin
   * tells what changed (an event, a notification), unless `first`. Its failure is logged and
   * undoes nothing. It never asks for a read of its own instance (`DataSourceHandle.refresh`):
   * that read waits for this call to end, which would wait for it.
   */
  readonly applied?: (applied: Applied<P>) => Effect.Effect<void>
}

/** A data source whose reader is given: its instances. */
export interface DataSourceHandle<P> {
  /**
   * Opens the instance `key` with `params` (plain JSON, kept with it): it is read at once, then
   * on its cadence. Opening it again with the same parameters only gives its cadence again; with
   * others, the instance starts over (its next read is `first`).
   *
   * `everyMs`: how often it reads while a page of Daive is shown (60 s without it); the store
   * reads less often while none is, and later after each failure.
   */
  readonly open: (
    key: string,
    params: P,
    options?: { readonly everyMs?: number },
  ) => Effect.Effect<void>
  /** Closes the instance: it no longer holds any row, and the rows no other instance holds go. */
  readonly close: (key: string) => Effect.Effect<void>
  /**
   * Reads the instance `key` now, or every open instance of the source without it, as asked
   * (`ReadContext.asked`); answers once those reads ended, whatever they found.
   */
  readonly refresh: (key?: string) => Effect.Effect<void>
  /**
   * Runs `write`, the plugin's own write to the outside service about the row `id` of `kind` (a
   * declared kind of its store, of any of its sources), and marks that row as its own doing:
   * from the start of `write` until a read that started after `write` ended, and whose instance
   * holds the row or saw it change, has been applied. Meanwhile what the reads find changed on
   * it is Daive's own: `Applied.mine` says so, and the events recorded about it are marked
   * (`scope.byDaive`). A read already under way when `write` ended does not clear the mark.
   *
   * The mark holds whatever `write` gives, a failure too: a write that failed may still have
   * reached the service. A mark no read ever clears only keeps that row quiet.
   */
  readonly writing: <A, E, R>(
    kind: string,
    id: RowId,
    write: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E, R>
  /** How the reads of its instances go, at once and then on every change. */
  readonly statuses: Stream.Stream<ReadonlyArray<DataSourceStatus>>
}

/** Which rows of a kind; every field narrows. */
export interface RowQuery {
  readonly kind: string
  /** Only the rows this instance holds. */
  readonly source?: { readonly name: string; readonly key: string }
  /** Equality on declared fields; a `string[]` field passes when it holds the value. */
  readonly where?: Readonly<Record<string, string | number | boolean>>
  /** Only the rows this row owns. */
  readonly owner?: { readonly kind: string; readonly id: RowId }
}

/**
 * The plugin's own store: another plugin's is out of reach. Rows are written by the reads of its
 * data sources only; everything else here reads. Rows come in no order a plugin may rely on.
 */
export class Store extends Context.Service<
  Store,
  {
    /**
     * Gives the declared source `name` its reader, until the scope closes; its instances are then
     * no longer read, and what they hold stays.
     */
    readonly source: <P>(
      name: string,
      reader: DataSourceReader<P>,
    ) => Effect.Effect<DataSourceHandle<P>, never, Scope.Scope>
    readonly get: (kind: string, id: RowId) => Effect.Effect<Option.Option<Row>>
    readonly rows: (query: RowQuery) => Effect.Effect<ReadonlyArray<Row>>
    readonly count: (query: RowQuery) => Effect.Effect<number>
    /** The rows now, then again after each write that touched the kind, once it settled (300 ms). */
    readonly watch: (query: RowQuery) => Stream.Stream<ReadonlyArray<Row>>
    /**
     * Says how the value `field` of a row of `kind` is read on demand (`KindSpec.lazy`), until
     * the scope closes.
     */
    readonly lazyReader: (
      kind: string,
      field: string,
      read: (row: Row) => Effect.Effect<unknown, SourceFailed>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * The value `field` of the row `id` (plain JSON, scrubbed): read through its reader the first
     * time, then kept until the row changes or leaves. None when the store does not hold the row.
     */
    readonly lazy: (
      kind: string,
      id: RowId,
      field: string,
    ) => Effect.Effect<Option.Option<unknown>, SourceFailed>
    /**
     * Empties the store and reads every open instance again in full, telling nobody (each read is
     * `first`). What a plugin does when a row it kept no longer decodes with its schema; `version`
     * of its declaration is the way to say so ahead.
     */
    readonly rebuild: Effect.Effect<void>
  }
>()("@daive/sdk/server/Store") {}
