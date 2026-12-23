import {
  FALLBACK_CATEGORY,
  NAV_CATEGORIES,
  type NavCategory,
  type Text,
} from "@daive/sdk/contracts"
import {
  type Contributed,
  type CoreNavEntry,
  type CoreNavPlace,
  type IconComponent,
  type NavAction,
  type NavBadge,
  type NavigationEntry,
  type NavigationSection,
  pluginRoute,
} from "@daive/sdk/web"
import type { Atom } from "effect/reactivity"
import type { ComponentType } from "react"

/**
 * The places of the sidebar, top to bottom: the core's top, out of any category; the categories,
 * in the core's order; Plugins and Settings pinned at the foot.
 */
export type SidebarPlace = CoreNavPlace

export const SIDEBAR_PLACES: ReadonlyArray<SidebarPlace> = ["top", ...NAV_CATEGORIES, "bottom"]

/** An entry as the sidebar draws it, the core's and the plugins' alike. */
export interface SidebarEntry {
  readonly key: string
  readonly label: Text
  readonly icon: IconComponent
  /** The route it leads to. */
  readonly path: string
  /** The route prefix that makes it active. */
  readonly match: string
  readonly badge?: Atom.Atom<NavBadge | null>
  readonly children?: ComponentType
  /** The button shown beside it on hover. */
  readonly action?: NavAction
  /** The plugin it comes from, rendered inside its boundary. */
  readonly plugin?: string
}

/** The category of each plugin, from its manifest (`LoadedPlugin.category`). */
export type CategoryOf = (plugin: string) => NavCategory

const isCategory = (value: unknown): value is NavCategory =>
  (NAV_CATEGORIES as ReadonlyArray<unknown>).includes(value)

/**
 * The category of a plugin's entry: its own if it gives one, its plugin's otherwise. What a
 * plugin's code says is checked: never the core's own places, never nowhere.
 */
export const entryCategory = (
  { plugin, value }: Contributed<NavigationEntry>,
  categoryOf: CategoryOf,
): NavCategory => (isCategory(value.category) ? value.category : categoryOf(plugin))

/** A plugin's entry without an `order` comes after those that give one. */
const DEFAULT_ORDER = 100

/** An entry of the plugin `plugin`, as the sidebar draws it. */
export const pluginEntry = (plugin: string, value: NavigationEntry): SidebarEntry => {
  const path = pluginRoute(plugin, value.path)
  return {
    key: `${plugin}:${value.path ?? "/"}`,
    label: value.label,
    icon: value.icon,
    path,
    match: value.match === undefined ? path : pluginRoute(plugin, value.match),
    ...(value.badge === undefined ? {} : { badge: value.badge }),
    plugin,
  }
}

/**
 * The entries of each place: the core's and the plugins' of the same category together, the
 * lowest `order` first, the core's first for the same order (a plugin's 25 goes between the core's
 * 20 and 30). `top` and `bottom` hold the core's only.
 */
export const sidebarSections = (
  core: ReadonlyArray<CoreNavEntry>,
  plugins: ReadonlyArray<Contributed<NavigationEntry>>,
  categoryOf: CategoryOf,
): Readonly<Record<SidebarPlace, ReadonlyArray<SidebarEntry>>> => {
  const ofCore = (place: SidebarPlace) =>
    core
      .filter((entry) => entry.category === place)
      .map((entry) => ({
        order: entry.order,
        entry: {
          key: `core:${entry.path}`,
          label: entry.label,
          icon: entry.icon,
          path: entry.path,
          match: entry.match ?? entry.path,
          ...(entry.badge === undefined ? {} : { badge: entry.badge }),
          ...(entry.children === undefined ? {} : { children: entry.children }),
          ...(entry.action === undefined ? {} : { action: entry.action }),
        } satisfies SidebarEntry,
      }))
  const ofPlugins = (place: SidebarPlace) =>
    plugins
      .filter((one) => entryCategory(one, categoryOf) === place)
      .map(({ plugin, value }) => {
        return { order: value.order ?? DEFAULT_ORDER, entry: pluginEntry(plugin, value) }
      })
  // A stable sort: the core's come first for the same order, then the plugins' as given.
  const of = (place: SidebarPlace): ReadonlyArray<SidebarEntry> =>
    [...ofCore(place), ...ofPlugins(place)]
      .toSorted((a, b) => a.order - b.order)
      .map(({ entry }) => entry)
  const sections: Partial<Record<SidebarPlace, ReadonlyArray<SidebarEntry>>> = {}
  for (const place of SIDEBAR_PLACES) sections[place] = of(place)
  return sections as Record<SidebarPlace, ReadonlyArray<SidebarEntry>>
}

/** Whether the entry that matches `match` is the current one at `path`. */
export const isCurrent = (match: string, path: string): boolean =>
  match === "/" ? path === "/" : path === match || path.startsWith(`${match}/`)

/**
 * The entry of a section to light at `path`: of those that match, the closest one. The page that
 * lists the others (`/p/pages`) is so lit on its own address, not on theirs.
 */
export const currentIn = (
  entries: ReadonlyArray<SidebarEntry>,
  path: string,
): SidebarEntry | null =>
  entries
    .filter((entry) => isCurrent(entry.match, path))
    .toSorted((a, b) => b.match.length - a.match.length)
    .at(0) ?? null

/** The plugins' own sections that come after `category`; `work` for one that names no category. */
export const sectionsAfter = (
  sections: ReadonlyArray<Contributed<NavigationSection>>,
  category: NavCategory,
): ReadonlyArray<Contributed<NavigationSection>> =>
  sections.filter(
    ({ value }) => (isCategory(value.after) ? value.after : FALLBACK_CATEGORY) === category,
  )

/** The categories folded until I unfold them: Contributing, for Daive's contributors. */
export const FOLDED_BY_DEFAULT: ReadonlyArray<NavCategory> = ["contributing"]

/** Where this browser keeps which categories, and which sections of a plugin, I folded. */
export const FOLDED_KEY = "daive.sidebar.folded"

/**
 * The groups folded, as this browser kept them (a category by its name, a plugin's section by its
 * id): `FOLDED_BY_DEFAULT` until I fold or unfold one, then exactly my choice. One of a plugin that
 * does not run now is kept for when it does.
 */
export const readFolded = (raw: string | null): ReadonlyArray<string> => {
  if (raw === null) return FOLDED_BY_DEFAULT
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return FOLDED_BY_DEFAULT
    return parsed.filter((one) => typeof one === "string")
  } catch {
    return FOLDED_BY_DEFAULT
  }
}

/** The folded groups once `group` is folded or unfolded. */
export const toggleFolded = (
  folded: ReadonlyArray<string>,
  group: string,
): ReadonlyArray<string> =>
  folded.includes(group) ? folded.filter((one) => one !== group) : [...folded, group]

/**
 * What a group shows of its entries: all of them unfolded; folded, only the one I am on, so the
 * page I am on stays in sight.
 */
export const shownEntries = (
  entries: ReadonlyArray<SidebarEntry>,
  folded: boolean,
  current: (entry: SidebarEntry) => boolean,
): ReadonlyArray<SidebarEntry> => (folded ? entries.filter(current) : entries)

/**
 * How many entries the plugins put in each category: what the sidebar keeps room for next time.
 */
export type NavShape = Readonly<Partial<Record<NavCategory, number>>>

/** Where this browser keeps the last shape of the plugins' entries. */
export const NAV_SHAPE_KEY = "daive.nav.shape"

export const navShapeOf = (
  plugins: ReadonlyArray<Contributed<NavigationEntry>>,
  categoryOf: CategoryOf,
): NavShape => {
  const shape: Partial<Record<NavCategory, number>> = {}
  for (const one of plugins) {
    const category = entryCategory(one, categoryOf)
    shape[category] = (shape[category] ?? 0) + 1
  }
  return shape
}

/** The shape this browser kept, or none when it is missing or not what Daive wrote. */
export const readNavShape = (raw: string | null): NavShape => {
  if (raw === null) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== "object" || parsed === null) return {}
    const shape: Partial<Record<NavCategory, number>> = {}
    for (const category of NAV_CATEGORIES) {
      const count = (parsed as Record<string, unknown>)[category]
      if (typeof count === "number" && Number.isInteger(count) && count > 0 && count < 20)
        shape[category] = count
    }
    return shape
  } catch {
    return {}
  }
}

/**
 * While the plugins load, the rows to keep for the entries they had last time and have not given
 * yet: the categories under them stay where they will be, rather than pushed down as they arrive.
 */
export const pendingRows = (
  remembered: NavShape,
  plugins: ReadonlyArray<Contributed<NavigationEntry>>,
  category: NavCategory,
  categoryOf: CategoryOf,
): number =>
  Math.max(0, (remembered[category] ?? 0) - (navShapeOf(plugins, categoryOf)[category] ?? 0))
