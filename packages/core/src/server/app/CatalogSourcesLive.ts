import { Effect, Layer, Stream } from "effect"
import { CatalogSources } from "../catalog/index.ts"
import { EventKinds } from "../events/index.ts"
import { SchemaStore } from "../schemas/index.ts"
import { declaredStoreOf, Stores } from "../store/index.ts"

/**
 * What the catalog reads of the store, the events and the schemas, which it does not know: the rows
 * of a plugin's store for a target kind "of the store", the stores declared now, the kinds of event
 * declared now, for the events of each target kind, and the schemas I wrote.
 */
export const CatalogSourcesLive = Layer.effect(
  CatalogSources,
  Effect.gen(function* () {
    const stores = yield* Stores
    const eventKinds = yield* EventKinds
    const schemas = yield* SchemaStore
    return CatalogSources.of({
      rows: (owner, query) => stores.watch(owner, query),
      stores: Stream.map(stores.declared, (declared) =>
        [...declared].map(([owner, schema]) => declaredStoreOf(owner, schema)),
      ),
      eventKinds: eventKinds.changes,
      schemas: schemas.named,
    })
  }),
)
