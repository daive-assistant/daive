import { type ComponentType, createContext, useContext } from "react"
import type { NavCategory, Text } from "../contracts/index.ts"
import { pluginRoute } from "./router.tsx"

/** Any component that takes a `className` is an icon: a lucide icon, most of the time. */
export type IconComponent = ComponentType<{ readonly className?: string }>

/** The parameters of a route: `:name` segments, and `*` for a last star. */
export interface PageProps {
  readonly params: Readonly<Record<string, string>>
}

/** A page of a plugin, at `path` under the plugin's own route (`pluginRoute`). */
export interface PluginPage {
  /** Under `/p/<id>`: `/`, `/items/:id`, or a final `*`. */
  readonly path: string
  readonly component: ComponentType<PageProps>
  /** The window's title while the page shows, unless the page's own header sets one. */
  readonly title: Text
  /** `scroll` (default): the page scrolls; `fill`: its panes manage their own scroll. */
  readonly layout?: "scroll" | "fill"
}

/** An entry of the sidebar that leads to a page of the plugin. */
export interface NavigationEntry {
  readonly label: Text
  /** Required: the collapsed rail shows the icon alone. */
  readonly icon: IconComponent
  /** A page of the plugin, `/` without one. */
  readonly path?: string
  /**
   * Its category in the sidebar (`NAV_CATEGORIES`): the plugin's own, from its manifest, without
   * one. Give one only for an entry that belongs elsewhere than the plugin.
   */
  readonly category?: NavCategory
  /** Within its category, the lowest first, among the core's entries too; 100 without one. */
  readonly order?: number
  /** The route prefix that makes it active; its own route without one. */
  readonly match?: string
}

/** The web side of a plugin, the default export of its web entry. Everything is optional. */
export interface WebPlugin {
  readonly pages?: ReadonlyArray<PluginPage>
  readonly navigation?: ReadonlyArray<NavigationEntry>
}

export const defineWebPlugin = (plugin: WebPlugin): WebPlugin => plugin

/** What a component of a plugin knows of the plugin it belongs to. */
export interface PluginScope {
  readonly id: string
  /** The route of the page `path` of this plugin. */
  readonly route: (path?: string) => string
}

export const PluginScopeContext = createContext<PluginScope | null>(null)

export const pluginScopeOf = (id: string): PluginScope => ({
  id,
  route: (path) => pluginRoute(id, path),
})

/** The plugin the component is rendered for. Throws outside a plugin's contribution. */
export const usePluginScope = (): PluginScope => {
  const scope = useContext(PluginScopeContext)
  if (scope === null) throw new Error("usePluginScope is read outside a plugin's component.")
  return scope
}
