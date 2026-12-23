import { useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  type CatalogSchema,
  type CatalogSnapshot,
  namedSchemasOf,
  type SchemaUse,
  schemaUsesOf,
  type TargetKindInfo,
  unfitUsesOf,
} from "../contracts/index.ts"
import { DaiveClient } from "./client.ts"
import { pluginsAtom } from "./core.ts"
import { watchAtom } from "./watch.ts"

/**
 * The catalog of the core (`WatchCatalog`): kinds of target with their stages and views, kinds of
 * action, operations, session tools, launchables. One subscription for the app and its plugins,
 * alive across pages.
 */
export const catalogAtom = watchAtom(DaiveClient, "WatchCatalog", undefined).pipe(Atom.keepAlive)

/** The catalog once read, `null` before. */
export const catalogValueAtom = Atom.make((get): CatalogSnapshot | null => {
  const catalog = get(catalogAtom)
  return AsyncResult.isSuccess(catalog) ? catalog.value : null
})

/** Every named schema of the catalog (`namedSchemasOf`); none before it is read. */
export const namedSchemasAtom = Atom.make((get): ReadonlyArray<CatalogSchema> => {
  const catalog = get(catalogValueAtom)
  return catalog === null ? [] : namedSchemasOf(catalog)
})

/** Where each named schema is used, by its whole name (`schemaUsesOf`); none before it is read. */
export const schemaUsesAtom = Atom.make((get): ReadonlyMap<string, ReadonlyArray<SchemaUse>> => {
  const catalog = get(catalogValueAtom)
  return catalog === null ? new Map() : schemaUsesOf(catalog)
})

/** What no longer fits a schema it uses, by the key of the holder (`unfitUsesOf`). */
export const unfitUsesAtom = Atom.make((get) => unfitUsesOf(get(schemaUsesAtom)))

/** The kind of target `kind` as the catalog declares it; `null` while unknown or absent. */
export const targetKindAtom = Atom.family((kind: string) =>
  Atom.make((get): TargetKindInfo | null => {
    const catalog = get(catalogValueAtom)
    return catalog?.targetKinds.find((info) => info.kind === kind) ?? null
  }),
)

/** Whether the plugin `id` runs (`state` active), as `pluginsAtom` says; `false` while unknown. */
export const pluginActiveAtom = Atom.family((id: string) =>
  Atom.make((get): boolean => {
    const plugins = get(pluginsAtom)
    return (
      AsyncResult.isSuccess(plugins) &&
      plugins.value.some((one) => one.manifest.id === id && one.state === "active")
    )
  }),
)

/**
 * Whether the plugin `id` runs, for a plugin that offers something only while another one does:
 * what it brings shows only then.
 */
export const usePluginActive = (id: string): boolean => useAtomValue(pluginActiveAtom(id))
