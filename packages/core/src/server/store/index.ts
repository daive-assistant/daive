/**
 * The store context: what the plugins read of outside services, kept in one SQLite file of the
 * home as a cache that is rebuilt and never migrated, and the cadence of the reads.
 */
import { Layer } from "effect"
import { NodeSqlite } from "./adapters/NodeSqlite.ts"
import { DataSources } from "./application/DataSources.ts"
import { Stores } from "./application/Stores.ts"

export {
  NodeSqlite,
  openCache,
  STORE_FILE,
  STORE_FILE_MODE,
  STORE_FOLDER,
} from "./adapters/NodeSqlite.ts"
export { DataSources, UNOPENED_GRACE_MS } from "./application/DataSources.ts"
export { AppliedOwnWrites, isOwnWrite } from "./application/OwnWrites.ts"
export {
  type InstanceState,
  Stores,
  WATCH_SETTLE_MS,
  type Written,
} from "./application/Stores.ts"
export { LAYOUT_VERSION } from "./domain/sql.ts"
export { type Database, StoreDatabase } from "./ports/Database.ts"
export { StoreHandlers } from "./rpc/handlers.ts"

/**
 * Every service of the context: the stores, over the file `NodeSqlite` opens, and the reads of
 * their data sources. Still needs `Home` and the `Redactor`.
 */
export const StoreLive = DataSources.layer.pipe(
  Layer.provideMerge(Stores.layer),
  Layer.provideMerge(NodeSqlite),
)
