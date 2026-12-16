import { categoryOf, type NavCategory, type PluginState } from "@daive/sdk/contracts"
import type { WebPlugin } from "@daive/sdk/web"

/** A plugin that runs and whose web side is loaded, with its catalogs registered. */
export interface LoadedPlugin {
  readonly id: string
  readonly name: string
  readonly category: NavCategory
  readonly web: WebPlugin
}

/** What the shell reads of a plugin the server lists (`Plugin` of `WatchPlugins`). */
export interface ListedPlugin {
  readonly manifest: {
    readonly id: string
    readonly name: string
    readonly category?: NavCategory | undefined
  }
  readonly state: PluginState
  readonly web: boolean
}

/** Whether the catalog namespace `namespace` is the plugin `plugin`'s own: its id, or under it. */
export const inNamespace = (plugin: string, namespace: string): boolean =>
  namespace === plugin || namespace.startsWith(`${plugin}.`)

/** The plugins the shell mounts: those the server says run, and no other. */
export const activePlugins = <P extends ListedPlugin>(listed: ReadonlyArray<P>): ReadonlyArray<P> =>
  listed.filter((plugin) => plugin.state === "active")

/** What the shell knows of the plugins' web sides at a moment. */
export interface PluginsView {
  /** Loaded, by name. */
  readonly loaded: ReadonlyArray<LoadedPlugin>
  /** Running with a web side not loaded yet, nor failed: their pages wait for it. */
  readonly pending: ReadonlySet<string>
  /** Running, but their catalogs or web side could not be loaded: they show nothing. */
  readonly broken: ReadonlySet<string>
}

/**
 * The view of the running plugins `active`, given the web sides loaded so far and those that
 * failed. A plugin without a web side is in none of the three.
 */
export const pluginsViewOf = (
  active: ReadonlyArray<ListedPlugin>,
  webs: ReadonlyMap<string, WebPlugin>,
  broken: ReadonlySet<string>,
): PluginsView => {
  const loaded = active
    .flatMap(({ manifest }): ReadonlyArray<LoadedPlugin> => {
      const web = webs.get(manifest.id)
      return web === undefined || broken.has(manifest.id)
        ? []
        : [{ id: manifest.id, name: manifest.name, category: categoryOf(manifest), web }]
    })
    .toSorted((a, b) => a.name.localeCompare(b.name))
  const pending = new Set(
    active
      .filter(({ manifest, web }) => web && !webs.has(manifest.id) && !broken.has(manifest.id))
      .map(({ manifest }) => manifest.id),
  )
  const failed = new Set(
    active.filter(({ manifest }) => broken.has(manifest.id)).map(({ manifest }) => manifest.id),
  )
  return { loaded, pending, broken: failed }
}
