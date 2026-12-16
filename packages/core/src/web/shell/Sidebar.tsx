import { categoryTitle, type NavCategory } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { BrandMark } from "@daive/sdk/ui"
import { Link, routeOf, usePath } from "@daive/sdk/web"
import { Puzzle } from "lucide-react"
import { useId } from "react"
import { ShellMessages } from "../messages.ts"
import { usePlugins } from "../plugins/PluginsProvider.tsx"
import {
  type CoreNavEntry,
  isCurrent,
  type SidebarEntry,
  shownCategories,
  sidebarSections,
} from "./sidebar.ts"

/** The core's own entries: the Plugins page, at the foot. */
const CORE_NAV: ReadonlyArray<CoreNavEntry> = [
  {
    label: ShellMessages.text("pluginsTitle"),
    icon: Puzzle,
    path: "/plugins",
    place: "bottom",
    order: 10,
  },
]

const FOCUS =
  "outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"

/** A navigation item: 36 px, radius 8; the current one a raised pill with an accent icon. */
const ITEM = `group/nav flex h-9 items-center gap-3 rounded-lg px-3 text-body font-medium transition-colors duration-fast ${FOCUS}`
const ITEM_CURRENT = "bg-raised text-primary shadow-xs ring-1 ring-default"
const ITEM_IDLE = "text-secondary hover:bg-hover hover:text-primary"

const Entry = ({ entry, path }: { readonly entry: SidebarEntry; readonly path: string }) => {
  const text = useText()
  const current = isCurrent(entry.match, path)
  return (
    <li>
      <Link
        to={entry.path}
        aria-current={current ? "page" : undefined}
        className={`${ITEM} ${current ? ITEM_CURRENT : ITEM_IDLE}`}
      >
        <entry.icon
          aria-hidden
          className={`size-4 shrink-0 ${current ? "text-accent" : "text-tertiary group-hover/nav:text-secondary"}`}
        />
        <span className="min-w-0 flex-1 truncate">{text(entry.label)}</span>
      </Link>
    </li>
  )
}

const Entries = ({
  entries,
  path,
  label,
  labelledBy,
}: {
  readonly entries: ReadonlyArray<SidebarEntry>
  readonly path: string
  readonly label?: string
  readonly labelledBy?: string
}) => (
  <ul aria-label={label} aria-labelledby={labelledBy} className="flex flex-col gap-0.5">
    {entries.map((entry) => (
      <Entry key={entry.key} entry={entry} path={path} />
    ))}
  </ul>
)

/** A category of the sidebar: its title in small capitals, then its entries. */
const Category = ({
  category,
  entries,
  path,
}: {
  readonly category: NavCategory
  readonly entries: ReadonlyArray<SidebarEntry>
  readonly path: string
}) => {
  const text = useText()
  const id = useId()
  return (
    <div className="flex flex-col" data-category={category}>
      <p
        id={id}
        className="mb-1 px-3 text-caption font-semibold tracking-wider text-tertiary uppercase"
      >
        {text(categoryTitle(category))}
      </p>
      <Entries entries={entries} path={path} labelledBy={id} />
    </div>
  )
}

/**
 * The sidebar: Daive's mark, a link home; the core's top entries; the plugins' entries, with the
 * core's, grouped by category (`NAV_CATEGORIES`), an empty category hidden; the core's foot.
 */
export const Sidebar = () => {
  const t = useT(ShellMessages)
  const path = routeOf(usePath())
  const { loaded } = usePlugins()
  const sections = sidebarSections(CORE_NAV, loaded)
  return (
    <nav aria-label={t("navigation")} className="flex w-64 shrink-0 flex-col bg-canvas px-3 py-4">
      <Link
        to="/"
        aria-label={t("home")}
        className={`flex items-center gap-2.5 rounded-lg px-2 ${FOCUS}`}
      >
        <BrandMark />
        <span className="truncate text-body font-semibold text-primary">Daive</span>
      </Link>
      <div className="-mx-1 mt-6 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1">
        {sections.top.length === 0 ? null : <Entries entries={sections.top} path={path} />}
        {shownCategories(sections).map((category) => (
          <Category key={category} category={category} entries={sections[category]} path={path} />
        ))}
      </div>
      {sections.bottom.length === 0 ? null : (
        <div className="mt-4">
          <Entries entries={sections.bottom} path={path} />
        </div>
      )}
    </nav>
  )
}
