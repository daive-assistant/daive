import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Refused } from "../values/Refused.ts"
import { ChannelStatus } from "./Channel.ts"
import { DataSourceStatus, Presence, StoreInfo } from "./DataSource.ts"

/**
 * The store, as the sync screens see it: how the reads go, and what is held. The rows themselves
 * reach the web through each plugin's own RPCs, in the plugin's own model.
 */
export class StoreRpcs extends RpcGroup.make(
  /** Every instance of every data source, at once and then on every change. */
  Rpc.make("WatchDataSources", { success: Schema.Array(DataSourceStatus), stream: true }),
  /**
   * Reads the instance `id` now (`DataSourceStatus.id`), or every instance without it; answers
   * once those reads ended, whatever they found. Refused when no plugin reads `id`.
   */
  Rpc.make("RefreshDataSource", {
    payload: { id: Schema.optionalKey(Schema.String) },
    error: Refused,
  }),
  /** Every channel a plugin opens to its service, at once and then on every change. */
  Rpc.make("WatchChannels", { success: Schema.Array(ChannelStatus), stream: true }),
  /**
   * Closes the channel `id` (`ChannelStatus.id`) and opens it again now, a refused one included;
   * answers at once: how it goes is in `WatchChannels`. Refused when no plugin opens `id`.
   */
  Rpc.make("ReconnectChannel", { payload: { id: Schema.String }, error: Refused }),
  /**
   * What the open page `page` (an id it made when it loaded) says of itself: when it changes, and
   * again every minute; a page not heard from for 3 min is gone.
   */
  Rpc.make("SetPresence", {
    payload: { page: Schema.String.check(Schema.isMaxLength(100)), presence: Presence },
  }),
  /** What each plugin's store holds now. */
  Rpc.make("ListStoreInfo", { success: Schema.Array(StoreInfo) }),
  /**
   * Empties the store of the plugin `owner` and reads its sources again in full, telling nobody
   * of what comes back. Refused when the plugin keeps no store.
   */
  Rpc.make("RebuildStore", { payload: { owner: Schema.String }, error: Refused }),
) {}
