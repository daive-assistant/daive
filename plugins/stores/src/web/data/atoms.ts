import { type CatalogSchema, literal } from "@daive/sdk/contracts"
import {
  hrefOf,
  type NavBadge,
  type NavigationEntry,
  namedSchemasAtom,
  type PaletteItem,
  type PluginClient,
  pluginClient,
  watchAtom,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { LayoutList, Plus } from "lucide-react"
import { StoresMessages } from "../../messages.ts"
import { type Shapes, shapesOf } from "../../shared/paths.ts"
import { StoresPlugin } from "../../shared/plugin.ts"
import type { ItemsQuery } from "../../shared/query.ts"
import type { StoreEntry, StoresRpcs } from "../../shared/rpcs.ts"
import { itemSchemasOf, titleOf } from "../../shared/store.ts"
import { lookOf } from "../model/look.ts"
import { PATHS, storeRoute } from "../routes.ts"

/** The client of this plugin's RPCs. Its type is written: inferred, it is more than a declaration holds. */
export const StoresClient: PluginClient<RpcGroup.Rpcs<typeof StoresRpcs>> =
  pluginClient(StoresPlugin)

/** My stores, followed live. */
export const storesAtom = watchAtom(StoresClient, "WatchStores", undefined).pipe(Atom.keepAlive)

/** The items a query keeps; the key is `itemsKey`. */
export const itemsAtom = Atom.family((key: string) => {
  const { store, query } = JSON.parse(key) as { store: string; query: ItemsQuery }
  return watchAtom(StoresClient, "WatchItems", { store, query })
})
export const itemsKey = (store: string, query: ItemsQuery): string =>
  JSON.stringify({ store, query })

/** One item; the key is `<store>/<id>`. */
export const itemAtom = Atom.family((key: string) => {
  const [store = "", id = ""] = key.split("/")
  return watchAtom(StoresClient, "WatchItem", { store, id })
})

export const saveStoreAtom = StoresClient.mutation("SaveStore")
export const deleteStoreAtom = StoresClient.mutation("DeleteStore")
export const addItemAtom = StoresClient.mutation("AddItem")
export const updateItemAtom = StoresClient.mutation("UpdateItem")
export const deleteItemsAtom = StoresClient.mutation("DeleteItems")

/** The schemas a store can be made of. */
export const itemSchemasAtom = Atom.make(
  (get): ReadonlyArray<CatalogSchema> => itemSchemasOf(get(namedSchemasAtom)),
)

/** What a relation can point to, by the name of its schema. */
export const shapesAtom = Atom.make((get): Shapes => shapesOf(get(namedSchemasAtom)))

/** My stores as last read, by title; `null` before. */
const knownAtom = Atom.make((get): ReadonlyArray<StoreEntry> | null => {
  const result = get(storesAtom)
  return AsyncResult.isSuccess(result)
    ? result.value.toSorted((a, b) =>
        titleOf(a.name, a.document).localeCompare(titleOf(b.name, b.document)),
      )
    : null
})

/** What waits for me in the list: stores that do not open. */
const listBadgeAtom = Atom.make((get): NavBadge | null => {
  if (AsyncResult.isFailure(get(storesAtom))) {
    return { count: 0, tone: "neutral", unreadable: StoresMessages.text("list.error") }
  }
  const broken = (get(knownAtom) ?? []).filter((one) => one.issues.length > 0).length
  return broken === 0 ? null : { count: broken, tone: "waiting" }
})

const ALL: NavigationEntry = {
  label: StoresMessages.text("nav.all"),
  icon: LayoutList,
  path: PATHS.list,
  badge: listBadgeAtom,
}

/** The rows of « Stores » in the menu: each store of mine that reads, then all of them. */
export const menuAtom = Atom.make((get): ReadonlyArray<NavigationEntry> => {
  const stores = get(knownAtom)
  if (stores?.length === 0) {
    return [{ label: StoresMessages.text("nav.create"), icon: Plus, path: PATHS.create }]
  }
  return [
    ...(stores ?? [])
      .filter((one) => one.document !== null)
      .map(
        ({ name, document }): NavigationEntry => ({
          label: literal(titleOf(name, document)),
          icon: lookOf(document).icon,
          path: `/s/${name}`,
        }),
      ),
    ALL,
  ]
})

/** The stores whose words hold `query`, for the command palette. */
export const paletteAtom = Atom.family((query: string) =>
  Atom.make((get): AsyncResult.AsyncResult<ReadonlyArray<PaletteItem>, unknown> => {
    const words = query.trim().toLowerCase()
    return AsyncResult.success(
      (get(knownAtom) ?? []).flatMap(({ name, document }) => {
        const title = titleOf(name, document)
        return document !== null && `${title} ${document.description}`.toLowerCase().includes(words)
          ? [{ key: name, title, icon: lookOf(document).icon, href: hrefOf(storeRoute(name)) }]
          : []
      }),
    )
  }),
)
