import { StoreRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { Channels } from "../application/Channels.ts"
import { DataSources } from "../application/DataSources.ts"
import { Stores } from "../application/Stores.ts"

/** `StoreRpcs`: each handler hands over to `DataSources`, which reads, to `Channels`, or to `Stores`, which keeps. */
export const StoreHandlers = StoreRpcs.toLayer(
  Effect.gen(function* () {
    const sources = yield* DataSources
    const channels = yield* Channels
    const stores = yield* Stores
    return StoreRpcs.of({
      WatchDataSources: () => sources.statuses,
      RefreshDataSource: ({ id }) => sources.refresh(id),
      WatchChannels: () => channels.statuses,
      ReconnectChannel: ({ id }) => channels.reconnect(id),
      SetPresence: ({ page, presence }) => sources.setPresence(page, presence),
      ListStoreInfo: () => stores.info,
      RebuildStore: ({ owner }) => sources.rebuild(owner),
    })
  }),
)
