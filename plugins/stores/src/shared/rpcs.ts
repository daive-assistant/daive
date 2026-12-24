import { Issue, Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Item, Values } from "./items.ts"
import { ItemsPage, ItemsQuery } from "./query.ts"
import { StoreDocument } from "./store.ts"

/** A store of mine, as its file and its schema are now. */
export const StoreEntry = Schema.Struct({
  /** The file's name without `.json`. */
  name: Schema.String,
  /** Its path. */
  file: Schema.String,
  /** `null`: the file does not read (an issue says why). */
  document: Schema.NullOr(StoreDocument),
  /** The fingerprint of the file as read: a save or a removal names it as its `base`. */
  digest: Schema.String,
  /** How many items it holds. */
  count: Schema.Int,
  /** Why it does not open; none: it does. */
  issues: Schema.Array(Issue),
})
export type StoreEntry = typeof StoreEntry.Type

const Store = { store: Schema.String }
const OneItem = { ...Store, id: Schema.String }

export const StoresRpcs = RpcGroup.make(
  /** My stores, at once then on every change. */
  Rpc.make("WatchStores", { success: Schema.Array(StoreEntry), stream: true }),
  /** Writes a store: a new one (`base` null), or over the one I read. */
  Rpc.make("SaveStore", {
    payload: {
      name: Schema.String,
      document: StoreDocument,
      base: Schema.NullOr(Schema.String),
    },
    error: Refused,
  }),
  /** Deletes a store and every item it holds. */
  Rpc.make("DeleteStore", {
    payload: { name: Schema.String, base: Schema.String },
    error: Refused,
  }),
  /** The items a query keeps, at once then on every change. */
  Rpc.make("WatchItems", {
    payload: { ...Store, query: ItemsQuery },
    success: ItemsPage,
    error: Refused,
    stream: true,
  }),
  /** The same, read once: what a field that picks an item offers. */
  Rpc.make("ListItems", {
    payload: { ...Store, query: ItemsQuery },
    success: ItemsPage,
    error: Refused,
  }),
  /** One item; `null` while there is none of this id. */
  Rpc.make("WatchItem", { payload: OneItem, success: Schema.NullOr(Item), stream: true }),
  Rpc.make("AddItem", {
    payload: { ...Store, values: Values },
    success: Schema.Struct({ id: Schema.String }),
    error: Refused,
  }),
  /** Changes the fields given; refused when the item changed since `base` (its `updatedAt`). */
  Rpc.make("UpdateItem", {
    payload: { ...OneItem, values: Values, base: Schema.Number },
    error: Refused,
  }),
  Rpc.make("DeleteItems", {
    payload: { ...Store, ids: Schema.Array(Schema.String) },
    error: Refused,
  }),
)
