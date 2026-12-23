import { categoryTitle, NAV_CATEGORIES, type NavCategory } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { BrandMark, CountBadge, IconButton, KeyCombo, Tooltip, useMediaQuery } from "@daive/sdk/ui"
import {
  hrefOf,
  Link,
  type NavAction,
  type NavBadge,
  type NavigationSection,
  PluginBoundary,
  routeOf,
  usePath,
  useSlots,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
} from "lucide-react"
import { Fragment, type ReactNode, useEffect, useId, useMemo, useState } from "react"
import { NotificationBell } from "../features/notifications/index.ts"
import { QueuePill } from "../features/runs/index.ts"
import {
  ActiveSessionsMenu,
  AutomaticWorkHeld,
  QuotaMenu,
  QuotaPill,
  useQuotaReached,
} from "../features/sessions/index.ts"
import { ShellMessages } from "../messages.ts"
import { coreNav } from "../nav/sections.ts"
import {
  type CategoryOf,
  currentIn,
  isCurrent,
  NAV_SHAPE_KEY,
  type NavShape,
  navShapeOf,
  pendingRows,
  pluginEntry,
  readNavShape,
  type SidebarEntry,
  sectionsAfter,
  shownEntries,
  sidebarSections,
  toggleFolded,
} from "../nav/sidebar.ts"
import { useCategoryOf } from "../nav/useCategoryOf.ts"
import { useNavigation } from "../nav/useNavigation.ts"
import { SidebarMenu } from "./SidebarMenu.tsx"
import {
  keepFolded,
  keepOpenRows,
  paletteAtom,
  sidebarCollapsedAtom,
  sidebarFoldedAtom,
  sidebarOpenRowsAtom,
  sidebarOverlayAtom,
} from "./state.ts"
import { useToggleSidebar } from "./useToggleSidebar.ts"
import { WIDE } from "./useWide.ts"

/** The full sidebar, or the rail of icons. */
type Mode = "full" | "rail"

const FOCUS =
  "outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"

/**
 * A navigation item: 36 px, radius 8, 14 px medium; the current one a raised pill with a line and
 * an accent icon, the others grey, darker on hover.
 */
const ITEM = `group/nav relative flex h-9 items-center gap-3 rounded-lg text-body font-medium transition-colors duration-fast ${FOCUS}`
const ITEM_CURRENT =
  "bg-raised text-primary shadow-xs ring-1 ring-default dark:bg-hover dark:ring-strong/60"
const ITEM_IDLE = "text-neutral hover:bg-default/60 hover:text-primary dark:text-secondary"
const ICON_CURRENT = "text-accent"
const ICON_IDLE = "text-tertiary group-hover/nav:text-secondary"

/**
 * The small uppercase label over a group of entries, as the button that folds its category: a
 * chevron on hover, always there once folded.
 */
const CATEGORY_LABEL = `group/category mb-1 flex h-6 w-full items-center gap-1.5 rounded-md px-3 text-left text-caption font-semibold tracking-wider text-tertiary uppercase transition-colors duration-fast hover:text-secondary ${FOCUS}`

const Badge = ({
  atom,
  mode,
  label,
}: {
  readonly atom: Atom.Atom<NavBadge | null>
  readonly mode: Mode
  readonly label: string
}) => {
  const badge = useAtomValue(atom)
  const text = useText()
  if (badge === null) return null
  if (badge.unreadable !== undefined) {
    // Its source fails: a mark that says so, never a count read before.
    const why = text(badge.unreadable)
    return (
      <span
        role="img"
        aria-label={why}
        title={why}
        data-testid="nav-badge-unreadable"
        className={
          mode === "full"
            ? "flex shrink-0 items-center text-waiting"
            : "absolute top-0.5 right-0.5 flex rounded-full bg-canvas text-waiting"
        }
      >
        <CircleAlert aria-hidden className={mode === "full" ? "size-4" : "size-3"} />
      </span>
    )
  }
  if (badge.count === 0) return null
  return mode === "full" ? (
    // A count in grey; what waits for me on an amber pill.
    <CountBadge
      count={badge.count}
      tone={badge.tone === "waiting" ? "waiting" : "muted"}
      label={`${badge.count}`}
    />
  ) : (
    // The rail: a dot on the icon; the tooltip and the name say the count.
    <span
      aria-hidden
      title={label}
      className={`absolute top-1 right-1 size-2 rounded-full ring-2 ring-canvas ${
        badge.tone === "waiting" ? "bg-waiting-dot" : "bg-neutral-dot"
      }`}
    />
  )
}

/** The rail's tooltip: the page's name, and its count as the full sidebar shows it ("Sessions · 6"). */
const RailLabel = ({
  label,
  atom,
}: {
  readonly label: string
  readonly atom: Atom.Atom<NavBadge | null>
}) => {
  const badge = useAtomValue(atom)
  const text = useText()
  if (badge === null) return label
  if (badge.unreadable !== undefined) return `${label} · ${text(badge.unreadable)}`
  return badge.count === 0 ? label : `${label} · ${badge.count}`
}

const BadgeCount = ({ atom }: { readonly atom: Atom.Atom<NavBadge | null> }) => {
  const badge = useAtomValue(atom)
  return badge === null || badge.count === 0 || badge.unreadable !== undefined ? null : (
    <span className="sr-only">{badge.count}</span>
  )
}

const Entry = ({
  entry,
  current,
  mode,
}: {
  readonly entry: SidebarEntry
  /** The page it leads to, or one under it, is the one shown. */
  readonly current: boolean
  readonly mode: Mode
}) => {
  const t = useT(ShellMessages)
  const text = useText()
  const rowsId = useId()
  const [openRows, setOpenRows] = useAtom(sidebarOpenRowsAtom)
  const label = text(entry.label)
  const foldable = mode === "full" && entry.children !== undefined
  const open = foldable && openRows.includes(entry.key)
  const toggleRows = () => {
    const next = open ? openRows.filter((key) => key !== entry.key) : [...openRows, entry.key]
    keepOpenRows(next)
    setOpenRows(next)
  }
  // Room on the right for the buttons laid over the link: the fold, and the action on hover.
  const room = foldable ? (entry.action === undefined ? "pr-9" : "pr-16") : ""
  const link = (
    <Link
      to={entry.path}
      aria-current={current ? "page" : undefined}
      className={`${ITEM} ${mode === "rail" ? "w-10 justify-center" : `px-3 ${room}`} ${
        current ? ITEM_CURRENT : ITEM_IDLE
      }`}
    >
      <entry.icon
        aria-hidden
        className={`size-4 shrink-0 transition-colors duration-fast ${current ? ICON_CURRENT : ICON_IDLE}`}
      />
      {mode === "full" ? (
        <span className="min-w-0 flex-1 truncate">{label}</span>
      ) : (
        <span className="sr-only">{label}</span>
      )}
      {entry.badge === undefined ? null : (
        <>
          <Badge atom={entry.badge} mode={mode} label={label} />
          {mode === "rail" ? <BadgeCount atom={entry.badge} /> : null}
        </>
      )}
    </Link>
  )
  const item = (
    <li className="group/item flex flex-col gap-0.5">
      {mode === "rail" ? (
        <Tooltip
          content={
            entry.badge === undefined ? label : <RailLabel label={label} atom={entry.badge} />
          }
          side="right"
        >
          {link}
        </Tooltip>
      ) : entry.action === undefined && !foldable ? (
        link
      ) : (
        // The entry's own buttons, beside the link (never inside it): its action shown on hover or
        // focus, and the fold of its rows always there.
        <div className="group/entry relative">
          {link}
          {entry.action === undefined ? null : (
            <IconButton
              icon={entry.action.icon}
              label={text(entry.action.label)}
              size="sm"
              href={hrefOf(entry.action.to)}
              className={`absolute top-1/2 -translate-y-1/2 bg-canvas opacity-0 transition-opacity group-hover/entry:opacity-100 focus-visible:opacity-100 ${
                foldable ? "right-8 group-has-[[data-rows]:empty]/item:right-1.5" : "right-1.5"
              }`}
            />
          )}
          {foldable ? (
            <IconButton
              icon={open ? ChevronDown : ChevronRight}
              label={t(open ? "hideRows" : "showRows", { label })}
              size="sm"
              aria-expanded={open}
              aria-controls={rowsId}
              onClick={toggleRows}
              // No fold while the rows are empty (no workspace yet): nothing to unfold.
              className="absolute top-1/2 right-1.5 -translate-y-1/2 text-tertiary group-has-[[data-rows]:empty]/item:hidden hover:text-secondary"
            />
          ) : null}
        </div>
      )}
      {foldable && entry.children !== undefined ? (
        // Rendered folded too, hidden: the fold knows whether there is anything to unfold.
        <div id={rowsId} data-rows hidden={!open}>
          <entry.children />
        </div>
      ) : null}
    </li>
  )
  return entry.plugin === undefined ? (
    item
  ) : (
    <PluginBoundary plugin={entry.plugin}>{item}</PluginBoundary>
  )
}

const SearchButton = ({ mode }: { readonly mode: Mode }) => {
  const t = useT(ShellMessages)
  const setPalette = useAtomSet(paletteAtom)
  if (mode === "rail") {
    return (
      <IconButton
        icon={Search}
        label={t("search")}
        shortcut="Mod+K"
        onClick={() => setPalette("all")}
        className="text-secondary hover:bg-default/60"
      />
    )
  }
  return (
    <button
      type="button"
      onClick={() => setPalette("all")}
      className={`flex h-8 w-full items-center gap-2 rounded-lg border border-default bg-raised pr-1.5 pl-2.5 text-body text-tertiary shadow-xs transition-colors hover:border-strong hover:text-secondary dark:bg-hover/60 dark:border-strong/60 ${FOCUS}`}
    >
      <Search aria-hidden className="size-3.5 shrink-0" />
      <span className="flex-1 text-left">{t("search")}</span>
      <span aria-hidden>
        <KeyCombo keys="Mod+K" />
      </span>
    </button>
  )
}

/** Daive: the gradient mark, the name and the tagline; a link home. */
const Brand = ({ mode }: { readonly mode: Mode }) => {
  const t = useT(ShellMessages)
  return (
    <Link
      to="/"
      aria-label={t("home")}
      className={`flex min-w-0 items-center gap-2.5 rounded-lg ${mode === "full" ? "px-2" : ""} ${FOCUS}`}
    >
      <BrandMark />
      {mode === "full" ? (
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-body font-semibold text-primary">Daive</span>
          <span className="truncate text-small text-secondary">{t("tagline")}</span>
        </span>
      ) : null}
    </Link>
  )
}

/** The shape of the plugins' entries last time, kept in this browser; written once they loaded. */
const useNavShape = (
  navigation: Parameters<typeof navShapeOf>[0],
  categoryOf: CategoryOf,
  loading: boolean,
): NavShape => {
  const [remembered] = useState(() => {
    try {
      return readNavShape(window.localStorage.getItem(NAV_SHAPE_KEY))
    } catch {
      return {}
    }
  })
  useEffect(() => {
    if (loading) return
    try {
      window.localStorage.setItem(NAV_SHAPE_KEY, JSON.stringify(navShapeOf(navigation, categoryOf)))
    } catch {
      // A browser that keeps nothing: the sidebar keeps no room next time.
    }
  }, [navigation, categoryOf, loading])
  return remembered
}

/** Rows kept for the plugins' entries still loading: a quiet bar where each will be. */
const PendingRows = ({ count, mode }: { readonly count: number; readonly mode: Mode }): ReactNode =>
  Array.from({ length: count }, (_, index) => (
    <li
      key={`pending-${index}`}
      aria-hidden
      className={`flex h-9 items-center gap-3 ${mode === "rail" ? "w-10 justify-center" : "px-3"}`}
    >
      <span className="size-4 shrink-0 rounded-sm bg-default/60 motion-safe:animate-pulse" />
      {mode === "full" ? (
        <span className="h-3 w-24 rounded-sm bg-default/60 motion-safe:animate-pulse" />
      ) : null}
    </li>
  ))

/**
 * How many things wait for me behind the entries of a folded category, as their badges count them
 * (`waiting` only): a folded category still says that something waits in it.
 */
const useWaiting = (entries: ReadonlyArray<SidebarEntry>): number => {
  const key = entries.map((entry) => entry.key).join("\n")
  // Made again only when the entries change: the same entries carry the same atoms.
  const atom = useMemo(() => {
    const badges = entries.flatMap((entry) => (entry.badge === undefined ? [] : [entry.badge]))
    return Atom.make((get) =>
      badges.reduce((sum, badge) => {
        const value = get(badge)
        return value === null || value.unreadable !== undefined || value.tone !== "waiting"
          ? sum
          : sum + value.count
      }, 0),
    )
  }, [key])
  return useAtomValue(atom)
}

/**
 * A group of entries: in the full sidebar, its title as the button that folds it (`id`, kept in
 * this browser), and the button of the group beside it; folded, it shows only the entry I am on,
 * and the count of what waits for me behind the others. The rail shows every entry, between rules.
 */
const Group = ({
  id,
  title,
  entries,
  current,
  pending = 0,
  action,
  mode,
}: {
  readonly id: string
  readonly title: string
  readonly entries: ReadonlyArray<SidebarEntry>
  readonly current: (entry: SidebarEntry) => boolean
  readonly pending?: number
  readonly action?: NavAction | undefined
  readonly mode: Mode
}) => {
  const t = useT(ShellMessages)
  const text = useText()
  const listId = useId()
  const [folded, setFolded] = useAtom(sidebarFoldedAtom)
  const waiting = useWaiting(entries)
  const full = mode === "full"
  const isFolded = full && folded.includes(id)
  const shown = shownEntries(entries, isFolded, current)
  const toggle = () => {
    const next = toggleFolded(folded, id)
    keepFolded(next)
    setFolded(next)
  }
  const label = (
    <button
      type="button"
      aria-expanded={!isFolded}
      aria-controls={listId}
      aria-label={
        isFolded && waiting > 0 ? t("categoryWaiting", { category: title, count: waiting }) : title
      }
      onClick={toggle}
      className={CATEGORY_LABEL}
    >
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {isFolded && waiting > 0 ? <CountBadge count={waiting} tone="waiting" label="" /> : null}
      <ChevronDown
        aria-hidden
        className={`size-3.5 shrink-0 transition-[transform,opacity] duration-fast ${
          isFolded
            ? "-rotate-90"
            : "opacity-0 group-hover/category:opacity-100 group-focus-visible/category:opacity-100"
        }`}
      />
    </button>
  )
  return (
    <div className="flex flex-col" data-category={id}>
      {!full ? null : action === undefined ? (
        label
      ) : (
        // Beside the title, never inside it: a button holds no other.
        <div className="flex items-start gap-1 pr-1.5">
          {label}
          <IconButton
            icon={action.icon}
            label={text(action.label)}
            size="sm"
            href={hrefOf(action.to)}
            className="-my-0.5 text-tertiary hover:bg-default/60 hover:text-secondary"
          />
        </div>
      )}
      <ul
        id={listId}
        aria-label={title}
        // Folded away from the page I am on: nothing left to list.
        hidden={isFolded && shown.length === 0}
        className="flex flex-col gap-0.5"
      >
        {shown.map((entry) => (
          <Entry key={entry.key} entry={entry} current={current(entry)} mode={mode} />
        ))}
        {isFolded ? null : <PendingRows count={pending} mode={mode} />}
      </ul>
    </div>
  )
}

/** A rule before a group, in the rail alone. */
const RailRule = ({ mode }: { readonly mode: Mode }) =>
  mode === "full" ? null : <hr aria-hidden className="w-6 border-default" />

/** A section a plugin brings (`navigationSections`): its rows followed, the closest one lit. */
const PluginSection = ({
  plugin,
  section,
  path,
  mode,
}: {
  readonly plugin: string
  readonly section: NavigationSection
  readonly path: string
  readonly mode: Mode
}) => {
  const text = useText()
  const rows = useAtomValue(section.entries)
  const entries = useMemo(() => rows.map((one) => pluginEntry(plugin, one)), [plugin, rows])
  const lit = currentIn(entries, path)
  if (entries.length === 0) return null
  return (
    <>
      <RailRule mode={mode} />
      <Group
        id={section.id}
        title={text(section.label)}
        entries={entries}
        current={(entry) => entry === lit}
        action={section.action}
        mode={mode}
      />
    </>
  )
}

/**
 * The foot of the sidebar: once Claude's limit is reached or while automatic work is held, that in
 * words; then the menu (`SidebarMenu`) and my Claude quotas.
 */
const Foot = ({
  mode,
  entries,
  path,
  quota,
}: {
  readonly mode: Mode
  readonly entries: ReadonlyArray<SidebarEntry>
  readonly path: string
  readonly quota: boolean
}) => {
  const reached = useQuotaReached()
  const full = mode === "full"
  return (
    <div className={`mt-3 flex flex-col gap-2 ${full ? "" : "items-center"}`}>
      {full ? (
        <div className="flex flex-col items-start gap-1.5 px-1 empty:hidden">
          {reached === null ? null : <QuotaPill reached={reached} />}
          <AutomaticWorkHeld />
        </div>
      ) : null}
      <div className={full ? "flex items-center gap-1.5" : "flex flex-col items-center gap-1"}>
        <SidebarMenu mode={mode} entries={entries} path={path} />
        {quota ? <QuotaMenu side={full ? "top" : "right"} align={full ? "start" : "end"} /> : null}
      </div>
    </div>
  )
}

/**
 * The sidebar's content, full or as a rail. `quota`: whether it holds my quotas, whose menu opens
 * from anywhere (`g u`): only one of the two shown at once has them.
 */
const Panel = ({ mode, quota = true }: { readonly mode: Mode; readonly quota?: boolean }) => {
  const t = useT(ShellMessages)
  const text = useText()
  const path = routeOf(usePath())
  const { loading = false, navigationSections } = useSlots()
  const navigation = useNavigation()
  const categoryOf = useCategoryOf()
  const sections = sidebarSections(coreNav, navigation, categoryOf)
  const toggle = useToggleSidebar()
  const remembered = useNavShape(navigation, categoryOf, loading)
  const pending = (category: NavCategory) =>
    loading ? pendingRows(remembered, navigation, category, categoryOf) : 0
  const current = (entry: SidebarEntry) => isCurrent(entry.match, path)
  const full = mode === "full"
  return (
    <div
      className={`flex h-full flex-col py-4 ${full ? "w-64 px-3" : "w-[60px] items-center px-2"}`}
    >
      {full ? (
        <div className="flex items-center justify-between gap-2 pr-1">
          <Brand mode={mode} />
          <NotificationBell />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-1.5">
          <Brand mode={mode} />
          <NotificationBell side="right" />
          <IconButton
            icon={PanelLeftOpen}
            label={t("expandSidebar")}
            shortcut="Mod+B"
            onClick={toggle}
            className="text-tertiary hover:bg-default/60"
          />
        </div>
      )}
      {full ? (
        // The search, and beside it the fold of the sidebar (`Mod+B`).
        <div className="mt-5 flex items-center gap-1">
          <SearchButton mode={mode} />
          <IconButton
            icon={PanelLeftClose}
            label={t("collapseSidebar")}
            shortcut="Mod+B"
            onClick={toggle}
            className="text-tertiary hover:bg-default/60"
          />
        </div>
      ) : (
        <div className="mt-2 flex flex-col items-center gap-1">
          <SearchButton mode={mode} />
        </div>
      )}
      <div className={`mt-2 flex flex-col gap-1 empty:hidden ${full ? "" : "items-center"}`}>
        <ActiveSessionsMenu mode={mode} />
        <QueuePill mode={mode} />
      </div>
      <div
        className={`-mx-1 mt-4 flex min-h-0 flex-1 flex-col overflow-y-auto px-1 ${full ? "gap-4" : "items-center gap-2"}`}
      >
        {sections.top.length === 0 ? null : (
          <ul className={`flex flex-col gap-0.5 ${full ? "" : "items-center"}`}>
            {sections.top.map((entry) => (
              <Entry key={entry.key} entry={entry} current={current(entry)} mode={mode} />
            ))}
          </ul>
        )}
        {NAV_CATEGORIES.map((category) => (
          <Fragment key={category}>
            {/* An empty category is hidden; one whose plugins still load keeps their rows. */}
            {sections[category].length + pending(category) === 0 ? null : (
              <>
                <RailRule mode={mode} />
                <Group
                  id={category}
                  title={text(categoryTitle(category))}
                  entries={sections[category]}
                  current={current}
                  pending={pending(category)}
                  mode={mode}
                />
              </>
            )}
            {sectionsAfter(navigationSections, category).map(({ plugin, value }) => (
              <PluginBoundary key={value.id} plugin={plugin}>
                <PluginSection plugin={plugin} section={value} path={path} mode={mode} />
              </PluginBoundary>
            ))}
          </Fragment>
        ))}
      </div>
      <Foot mode={mode} entries={sections.bottom} path={path} quota={quota} />
    </div>
  )
}

/**
 * The sidebar: Daive and the search at the top, my active sessions and the queue under it; the
 * core's top entries, then the core's and the plugins' entries in their categories, and the
 * sections a plugin brings after them, each under a small uppercase label that folds it; the menu (Plugins, Settings, the theme) and my Claude
 * quotas at the foot. From 1280 px it is full unless I fold it (`Mod+B`,
 * kept in this browser); below, a rail of icons whose names show in tooltips, and `Mod+B` shows
 * the full sidebar over the page until I go somewhere.
 */
export const Sidebar = () => {
  const t = useT(ShellMessages)
  const wide = useMediaQuery(WIDE)
  const collapsed = useAtomValue(sidebarCollapsedAtom)
  const [overlay, setOverlay] = useAtom(sidebarOverlayAtom)
  const path = usePath()
  const mode: Mode = wide && !collapsed ? "full" : "rail"

  // The overlay closes on navigation, and when the window grows wide.
  useEffect(() => setOverlay(false), [path, wide])
  useEffect(() => {
    if (!overlay) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOverlay(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [overlay, setOverlay])

  return (
    <>
      <nav aria-label={t("navigation")} className="relative shrink-0 bg-canvas">
        <Panel mode={mode} quota={!overlay || wide} />
      </nav>
      {overlay && !wide ? (
        <div className="fixed inset-0 z-40 flex">
          <nav aria-label={t("navigation")} className="h-full bg-canvas shadow-lg">
            <Panel mode="full" />
          </nav>
          <button
            type="button"
            aria-label={t("collapseSidebar")}
            onClick={() => setOverlay(false)}
            className="flex-1 bg-scrim backdrop-blur-[2px]"
          />
        </div>
      ) : null}
    </>
  )
}
