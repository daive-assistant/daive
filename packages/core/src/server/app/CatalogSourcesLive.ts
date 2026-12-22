import { Effect, Layer, Stream } from "effect"
import { CatalogSources } from "../catalog/index.ts"
import { EventKinds } from "../events/index.ts"
import { SchemaStore } from "../schemas/index.ts"
import { declaredStoreOf, Stores } from "../store/index.ts"
import { VariableStore } from "../variables/index.ts"

/**
 * What the catalog reads of the store, the events, the schemas and the variables, which it does not know: the rows
 * of a plugin's store for a target kind "of the store", the stores declared now, the kinds of event
 * declared now, for the events of each target kind, the schemas I wrote and the variables of the project.
 */
export const CatalogSourcesLive = Layer.effect(
  CatalogSources,
  Effect.gen(function* () {
    const stores = yield* Stores
    const eventKinds = yield* EventKinds
    const schemas = yield* SchemaStore
    const variables = yield* VariableStore
    return CatalogSources.of({
      rows: (owner, query) => stores.watch(owner, query),
      stores: Stream.map(stores.declared, (declared) =>
        [...declared].map(([owner, schema]) => declaredStoreOf(owner, schema)),
      ),
      eventKinds: eventKinds.changes,
      schemas: schemas.named,
      variables: variables.usable,
    })
  }),
)
