import { DaiveEvent, Dispatched, EventData, Notification, Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/** A tick as the plugin's own model gives it to its web side. */
export const Tick = Schema.Struct({ id: Schema.Number, parity: Schema.String })

/** The plugin's own RPCs, which the tests call on its WebSocket. */
export class TallyRpcs extends RpcGroup.make(
  /** The counter goes up by one at its source: the store sees it at its next read. */
  Rpc.make("Bump", { success: Schema.Number }),
  /**
   * Flips the parity of the tick `id` at its source: by the plugin itself (`own`, through its
   * store's `writing`, as a write of its own to the service would), or by someone else.
   */
  Rpc.make("Flip", { payload: { id: Schema.Number, own: Schema.Boolean } }),
  /** Makes the reads of the counter fail, or succeed again. */
  Rpc.make("Break", { payload: { broken: Schema.Boolean } }),
  /** The ticks its store holds, by id; with `parity`, those of that parity alone. */
  Rpc.make("Ticks", {
    payload: { parity: Schema.optionalKey(Schema.String) },
    success: Schema.Array(Tick),
  }),
  /** What its journal holds about the row `id` of `kind` (a tick without it), the newest first. */
  Rpc.make("History", {
    payload: {
      id: Schema.Number,
      kind: Schema.optionalKey(Schema.String),
      limit: Schema.optionalKey(Schema.Number),
    },
    success: Schema.Array(DaiveEvent),
  }),
  /**
   * Records `name`, as it is given, about the row `id` of `kind` (a tick without it); whether it
   * was recorded.
   */
  Rpc.make("Record", {
    payload: {
      name: Schema.String,
      id: Schema.Number,
      kind: Schema.optionalKey(Schema.String),
      data: Schema.optionalKey(EventData),
      key: Schema.optionalKey(Schema.String),
    },
    success: Schema.Boolean,
  }),
  /** Dispatches an event through its `Events` facet, as it is given. */
  Rpc.make("Dispatch", {
    payload: {
      name: Schema.String,
      data: Schema.optionalKey(EventData),
      key: Schema.optionalKey(Schema.String),
    },
    success: Dispatched,
    error: Refused,
  }),
  /** The names of the events its listener read since it was loaded, in order. */
  Rpc.make("Followed", { success: Schema.Array(Schema.String) }),
  /** Tells the person something of the kind `kind`, titled `title`. */
  Rpc.make("Notify", {
    payload: { kind: Schema.String, title: Schema.String },
    success: Notification,
    error: Refused,
  }),
  /** Requests `url` with the client the core gave it; the status it was answered. */
  Rpc.make("Fetch", { payload: { url: Schema.String }, success: Schema.Number, error: Refused }),
) {}
