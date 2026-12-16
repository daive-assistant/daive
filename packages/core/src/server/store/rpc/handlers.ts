import { StoreRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { DataSources } from "../application/DataSources.ts"
import { Stores } from "../application/Stores.ts"

/** `StoreRpcs`: each handler hands over to `DataSources`, which reads, or to `Stores`, which keeps. */
export const StoreHandlers = StoreRpcs.toLayer(
  Effect.gen(function* () {
    const sources = yield* DataSources
    const stores = yield* Stores
    return StoreRpcs.of({
      WatchDataSources: () => sources.statuses,
      RefreshDataSource: ({ id }) => sources.refresh(id),
      SetPresence: ({ page, presence }) => sources.setPresence(page, presence),
      ListStoreInfo: () => stores.info,
      RebuildStore: ({ owner }) => sources.rebuild(owner),
    })
  }),
)
