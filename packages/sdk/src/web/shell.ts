import type { Atom } from "effect/reactivity"
import { type ComponentType, createContext, type LazyExoticComponent, useContext } from "react"
import type { NavCategory, Text } from "../contracts/index.ts"
import type { IconComponent, NavBadge, PageProps } from "./plugin.ts"

/**
 * What the app's own features declare to the shell: their routes and their sidebar entries.
 * Plugins declare theirs through `defineWebPlugin` instead. The types live here, not in the app,
 * because a feature may not import the app's files.
 */

/** A route of the core app, declared by the feature that owns its page. */
export interface CoreRoute {
  /** `/sessions/:id`, `/settings/*`. The first route that matches wins. */
  readonly pattern: string
  /** `React.lazy`: one chunk per feature. */
  readonly page: LazyExoticComponent<ComponentType<PageProps>>
  /** The window's title while the page shows, unless the page's own header sets one. */
  readonly title: Text
  /** `scroll` (default): the main panel scrolls; `fill`: the page's panes manage their own. */
  readonly layout?: "scroll" | "fill"
  /**
   * Routes of one `frame` are one page (its tabs, each with its route): going from one to another
   * with the same parameters keeps the page mounted, its state with it. Each route its own page
   * otherwise.
   */
  readonly frame?: string
  /**
   * A route under `/settings/` with this shows as a tab of Settings, lowest `order` first. A
   * feature adds its own tab from its `routes.ts`: there is no shared tab list.
   */
  readonly settingsTab?: {
    readonly label: Text
    readonly order: number
    /** Its icon in the row of tabs. */
    readonly icon?: IconComponent
  }
}

/**
 * Where an entry of the core goes in the sidebar: one of the categories every entry shares with
 * the plugins' (`NAV_CATEGORIES`), or one of the two places outside them, `top` (Home) and
 * `bottom` (Plugins, Settings, pinned at the foot).
 */
export type CoreNavPlace = NavCategory | "top" | "bottom"

/** An entry of the sidebar declared by a feature (its `nav.ts`). */
export interface CoreNavEntry {
  readonly label: Text
  readonly icon: IconComponent
  /** The route it leads to. */
  readonly path: string
  readonly category: CoreNavPlace
  /**
   * Within its category, the lowest first, among the plugins' entries by order too (the core's
   * first for the same order).
   */
  readonly order: number
  /** `null`: no badge. */
  readonly badge?: Atom.Atom<NavBadge | null>
  /** The route prefix that makes it active; `path` without one. */
  readonly match?: string
  /** Rows under the entry, folded until I unfold them: workspaces under Workspaces. */
  readonly children?: ComponentType
  /** A small button beside the entry, shown on hover: "+" adds a workspace. */
  readonly action?: NavAction
}

/** The button beside a sidebar entry: where it leads, named by `label` (its tooltip). */
export interface NavAction {
  readonly label: Text
  readonly icon: IconComponent
  /** The route it leads to, `/workspaces?add=1`. */
  readonly to: string
}

/** Every core route, as the app aggregates them: Settings reads its tabs from it. */
export const CoreRoutesContext = createContext<ReadonlyArray<CoreRoute>>([])

/** Every core route of the app. */
export const useCoreRoutes = (): ReadonlyArray<CoreRoute> => useContext(CoreRoutesContext)
