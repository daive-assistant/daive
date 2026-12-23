/**
 * The store context: what the plugins read of outside services, kept in one SQLite file of the
 * home as a cache that is rebuilt and never migrated, the cadence of the reads, and the channels
 * that say what to read again.
 */
import { Layer } from "effect"
import { NodeSqlite } from "./adapters/NodeSqlite.ts"
import { Channels } from "./application/Channels.ts"
import { DataSources } from "./application/DataSources.ts"
import { StoreReads } from "./application/StoreReads.ts"
import { Stores } from "./application/Stores.ts"

export {
  NodeSqlite,
  openCache,
  STORE_FILE,
  STORE_FILE_MODE,
  STORE_FOLDER,
} from "./adapters/NodeSqlite.ts"
export { Channels } from "./application/Channels.ts"
export { DataSources, UNOPENED_GRACE_MS } from "./application/DataSources.ts"
export { AppliedOwnWrites, isOwnWrite } from "./application/OwnWrites.ts"
export { StoreReads } from "./application/StoreReads.ts"
export {
  type InstanceState,
  Stores,
  WATCH_SETTLE_MS,
  type Written,
} from "./application/Stores.ts"
export { declaredStoreOf, fingerprintTextOf } from "./domain/schema.ts"
export { LAYOUT_VERSION } from "./domain/sql.ts"
export { type Database, StoreDatabase } from "./ports/Database.ts"
export { StoreHandlers } from "./rpc/handlers.ts"

/**
 * Every service of the context: the stores, over the file `NodeSqlite` opens, the reads of their
 * data sources and their channels, and the reads a run's body makes by whole names. Still needs `Home` and the
 * `Redactor`.
 */
export const StoreLive = Layer.merge(StoreReads.layer, Channels.layer).pipe(
  Layer.provideMerge(DataSources.layer),
  Layer.provideMerge(Stores.layer),
  Layer.provideMerge(NodeSqlite),
)
