import { Schema } from "effect"
import { Text } from "../contracts/index.ts"

/**
 * What a plugin declares of its store (`definePlugin(id, { store: defineStore({ … }) })`): its
 * kinds of rows, the data sources that read them and the channels that say what to read again, by
 * local names, as data. The reading is code, on the server (`Store` of `@daive/sdk/server`).
 */

/** What may name a kind, a data source or a channel: lower case, digits and `_`, 40 characters at most. */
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
  /**
   * The field a relation keeps of a row, a text or a number of its own for each (a login); without
   * it, the row's id. Relations already made keep what they were made with: choose it once.
   */
  keyField: Schema.optionalKey(Schema.String),
  /**
   * The field a row is called by where the person picks one, a text or a number; without it, its
   * title, its name, its label or its first text.
   */
  labelField: Schema.optionalKey(Schema.String),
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

/**
 * A channel: a connection the plugin opens to its service, on which the service says at once what
 * to read again. While it is open, the data sources it speaks for are read less often. How it is
 * opened is code (`Store.channel`).
 */
export const ChannelSpec = Schema.Struct({
  /** Its name on the sync screens. */
  label: Text,
  /** The data sources it speaks for, by their names. */
  sources: Schema.Array(Schema.String),
})
export type ChannelSpec = typeof ChannelSpec.Type

/** What a plugin declares of its store, by local names. */
export const StoreSpec = Schema.Struct({
  /**
   * To raise when rows are written another way than before though no kind changed: what the
   * store holds is dropped and read again, as for any other change of the declaration.
   */
  version: Schema.optionalKey(Schema.Number),
  kinds: Schema.Record(Schema.String, KindSpec),
  sources: Schema.Record(Schema.String, DataSourceSpec),
  channels: Schema.optionalKey(Schema.Record(Schema.String, ChannelSpec)),
})
export type StoreSpec = typeof StoreSpec.Type

/**
 * The store of a plugin, for `definePlugin(id, { store })`.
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
 *   channels: {
 *     socket: { label: ForgeMessages.text("channel.socket"), sources: ["mine"] },
 *   },
 * })
 * ```
 */
export const defineStore = <const S extends StoreSpec>(spec: S): S => spec
