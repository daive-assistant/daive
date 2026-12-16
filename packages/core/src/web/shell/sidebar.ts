import { NAV_CATEGORIES, type NavCategory } from "@daive/sdk/contracts"
import type { Text } from "@daive/sdk/i18n"
import { type IconComponent, pluginRoute } from "@daive/sdk/web"
import type { LoadedPlugin } from "../plugins/loaded.ts"

/** The places of the sidebar, top to bottom: the top, each category in order, the foot. */
export type SidebarPlace = "top" | NavCategory | "bottom"

const isCategory = (value: unknown): value is NavCategory =>
  (NAV_CATEGORIES as ReadonlyArray<unknown>).includes(value)

export const SIDEBAR_PLACES: ReadonlyArray<SidebarPlace> = ["top", ...NAV_CATEGORIES, "bottom"]

/** An entry of the core's own in the sidebar. */
export interface CoreNavEntry {
  readonly label: Text
  readonly icon: IconComponent
  readonly path: string
  /** The route prefix that makes it current; its own path without one. */
  readonly match?: string
  readonly place: SidebarPlace
  readonly order: number
}

/** An entry as the sidebar draws it, the core's and the plugins' alike. */
export interface SidebarEntry {
  readonly key: string
  readonly label: Text
  readonly icon: IconComponent
  /** The route it leads to. */
  readonly path: string
  /** The route prefix that makes it current. */
  readonly match: string
  /** The plugin it comes from. */
  readonly plugin?: string
}

/** A plugin's entry without an `order` comes after those that give one. */
const DEFAULT_ORDER = 100

/**
 * The entries of each place: the core's and the plugins' of the same category together, the
 * lowest `order` first, the core's first for the same order, then the plugins' in the order they
 * are given. A plugin's entry goes in its own category, else in its plugin's (its manifest's).
 * `top` and `bottom` hold the core's only.
 */
export const sidebarSections = (
  core: ReadonlyArray<CoreNavEntry>,
  plugins: ReadonlyArray<LoadedPlugin>,
): Readonly<Record<SidebarPlace, ReadonlyArray<SidebarEntry>>> => {
  const all = [
    ...core.map((entry) => ({
      place: entry.place,
      order: entry.order,
      entry: {
        key: `core:${entry.path}`,
        label: entry.label,
        icon: entry.icon,
        path: entry.path,
        match: entry.match ?? entry.path,
      } satisfies SidebarEntry,
    })),
    ...plugins.flatMap(({ id, category, web }) =>
      (web.navigation ?? []).map((value) => {
        const path = pluginRoute(id, value.path)
        return {
          // What a plugin's code says is checked: never the core's own places, never nowhere.
          place: isCategory(value.category) ? value.category : category,
          order: value.order ?? DEFAULT_ORDER,
          entry: {
            key: `${id}:${value.path ?? "/"}`,
            label: value.label,
            icon: value.icon,
            path,
            match: value.match === undefined ? path : pluginRoute(id, value.match),
            plugin: id,
          } satisfies SidebarEntry,
        }
      }),
    ),
  ]
  const sections: Partial<Record<SidebarPlace, ReadonlyArray<SidebarEntry>>> = {}
  for (const place of SIDEBAR_PLACES) {
    // A stable sort: for the same order, the core's first, then the plugins' as given.
    sections[place] = all
      .filter((one) => one.place === place)
      .toSorted((a, b) => a.order - b.order)
      .map(({ entry }) => entry)
  }
  return sections as Record<SidebarPlace, ReadonlyArray<SidebarEntry>>
}

/** The categories that have entries, in their order: an empty one is not shown. */
export const shownCategories = (
  sections: Readonly<Record<SidebarPlace, ReadonlyArray<SidebarEntry>>>,
): ReadonlyArray<NavCategory> => NAV_CATEGORIES.filter((category) => sections[category].length > 0)

/** Whether the entry that matches `match` is the current one at `path` (a route without query). */
export const isCurrent = (match: string, path: string): boolean =>
  match === "/" ? path === "/" : path === match || path.startsWith(`${match}/`)
