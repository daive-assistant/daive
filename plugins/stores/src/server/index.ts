import { defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"
import { StoresPlugin } from "../shared/plugin.ts"
import { type StoreEntry, StoresRpcs } from "../shared/rpcs.ts"
import { Alone } from "./application/Alone.ts"
import { StoreCraft } from "./application/craft.ts"
import { type Hand, Items } from "./application/Items.ts"
import { Kinds } from "./application/Kinds.ts"
import { Stores } from "./application/Stores.ts"
import { Tools } from "./application/Tools.ts"

const ME: Hand = { by: "me" }

/** The calls of the pages: a hand over to the services. */
const Handlers = StoresRpcs.toLayer(
  Effect.gen(function* () {
    const stores = yield* Stores
    const items = yield* Items
    const alone = yield* Alone
    return StoresRpcs.of({
      WatchStores: () =>
        Stream.zipLatest(stores.changes, items.changes).pipe(
          Stream.map(([all, held]) =>
            all.map(
              ({ shape: _shape, ...store }): StoreEntry => ({
                ...store,
                count: held.get(store.name)?.size ?? 0,
              }),
            ),
          ),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        ),
      SaveStore: (input) => stores.save(input),
      DeleteStore: ({ name, base }) =>
        stores
          .remove(name, base)
          .pipe(Effect.andThen(items.clear(name)), Effect.andThen(alone.forget(name))),
      WatchItems: ({ store, query }) => items.watch(store, query),
      ListItems: ({ store, query }) => items.find(store, query),
      WatchItem: ({ store, id }) =>
        items.changes.pipe(
          // Nothing is said of an item before its store is read.
          Stream.filter((all) => all.has(store)),
          Stream.map((all) => all.get(store)?.get(id) ?? null),
          Stream.changesWith((a, b) => a === b),
        ),
      AddItem: ({ store, values }) =>
        Effect.map(items.add(store, values, ME), ({ id }) => ({ id })),
      UpdateItem: (input) => Effect.asVoid(items.update(input, ME)),
      DeleteItems: ({ store, ids }) => items.remove(store, ids, ME),
    })
  }),
)

/**
 * The server side of Stores: the files of my stores, their items with their indexes, and what the
 * rest of Daive does with them (targets, functions, session tools, Dave).
 */
export default defineServerPlugin(StoresPlugin, {
  layer: Layer.mergeAll(Handlers, Kinds, Tools, StoreCraft).pipe(
    Layer.provideMerge(Layer.mergeAll(Items.layer, Alone.layer)),
    Layer.provideMerge(Stores.layer),
  ),
})
