import { useT } from "@daive/sdk/i18n/react"
import { Button, IconButton, type LucideIcon, Menu, type MenuEntry } from "@daive/sdk/ui"
import { hrefOf, navigate } from "@daive/sdk/web"
import { ChevronDown } from "lucide-react"
import { type ReactNode, useEffect, useId, useRef, useState } from "react"
import { SettingsWebMessages } from "../messages.ts"
import { matchesMenuFilter } from "../model/menu.ts"

/** An entry of the menu on the left: a page of Settings. */
export interface SettingsEntry {
  readonly path: string
  readonly label: string
  readonly icon: LucideIcon | undefined
  /** `core`: Daive's own pages, on top; `plugins`: under "Plugins". */
  readonly group: "core" | "plugins"
}

/** A place of a page's own menu: a section of Claude Code's settings, a marketplace. */
export interface SettingsMenuItem {
  readonly key: string
  readonly label: ReactNode
  readonly icon?: LucideIcon | undefined
  /** What it holds, in grey on the right; nothing for `null` or 0. */
  readonly count?: number | null | undefined
  /** A mark before the count, told in words too (a marketplace that cannot be read). */
  readonly mark?: ReactNode
  readonly current: boolean
  readonly onSelect: () => void
}

/** Places of a page's menu under one name, or none for the first ones. */
export interface SettingsMenuGroup {
  readonly key: string
  readonly label?: ReactNode
  /** A button beside the group's name: "+" adds a marketplace. */
  readonly action?:
    | { readonly label: string; readonly icon: LucideIcon; readonly onSelect: () => void }
    | undefined
  readonly items: ReadonlyArray<SettingsMenuItem>
}

const cx = (...classes: ReadonlyArray<string | false | null | undefined>) =>
  classes.filter(Boolean).join(" ")

const FOCUS =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-focus"

const GROUP_LABEL = "text-caption font-medium uppercase tracking-wide text-tertiary"

/** A place of the page's menu, under its entry. */
const SubItem = ({ item }: { readonly item: SettingsMenuItem }) => {
  const Icon = item.icon
  const count = item.count ?? 0
  return (
    <li>
      <button
        type="button"
        onClick={item.onSelect}
        aria-current={item.current ? "true" : undefined}
        className={cx(
          "group/sub flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-small transition-colors duration-fast",
          FOCUS,
          item.current
            ? "bg-selected font-medium text-primary"
            : "text-secondary hover:bg-hover hover:text-primary",
        )}
      >
        {Icon === undefined ? null : (
          <Icon
            aria-hidden
            className={cx(
              "size-3.5 shrink-0",
              item.current ? "text-accent" : "text-tertiary group-hover/sub:text-secondary",
            )}
          />
        )}
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {item.mark}
        {count === 0 ? null : (
          <span className="text-caption font-normal tabular-nums text-tertiary">{count}</span>
        )}
      </button>
    </li>
  )
}

/** The page's own menu, under its entry, on a line that hangs from the entry's icon. */
const SubMenu = ({ groups }: { readonly groups: ReadonlyArray<SettingsMenuGroup> }) => (
  <div className="mt-0.5 mb-2 ml-[17px] flex flex-col gap-2 border-l border-subtle pl-2">
    {groups.map((group) => (
      <div key={group.key} className="flex flex-col gap-px">
        {group.label === undefined ? null : (
          <div className="flex h-7 items-center justify-between gap-2 pl-2">
            <span className={cx("truncate", GROUP_LABEL)}>{group.label}</span>
            {group.action === undefined ? null : (
              <IconButton
                size="sm"
                icon={group.action.icon}
                label={group.action.label}
                onClick={group.action.onSelect}
              />
            )}
          </div>
        )}
        <ul className="flex flex-col gap-px">
          {group.items.map((item) => (
            <SubItem key={item.key} item={item} />
          ))}
        </ul>
      </div>
    ))}
  </div>
)

const Entry = ({
  entry,
  current,
  menu,
}: {
  readonly entry: SettingsEntry
  readonly current: boolean
  readonly menu: ReadonlyArray<SettingsMenuGroup> | undefined
}) => {
  const Icon = entry.icon
  // The page's own menu shows under its entry, which then stands out by its weight only: the
  // place chosen in it carries the highlight.
  const own = current && menu !== undefined && menu.length > 0
  return (
    <li className="flex flex-col">
      <a
        href={hrefOf(entry.path)}
        aria-current={current ? "page" : undefined}
        className={cx(
          "group/entry flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-body transition-colors duration-fast",
          FOCUS,
          current
            ? own
              ? "font-medium text-primary hover:bg-hover"
              : "bg-selected font-medium text-primary"
            : "text-secondary hover:bg-hover hover:text-primary",
        )}
      >
        {Icon === undefined ? (
          <span aria-hidden className="size-4 shrink-0" />
        ) : (
          <Icon
            aria-hidden
            className={cx(
              "size-4 shrink-0",
              current ? "text-accent" : "text-tertiary group-hover/entry:text-secondary",
            )}
          />
        )}
        <span className="min-w-0 flex-1 truncate">{entry.label}</span>
      </a>
      {own ? <SubMenu groups={menu} /> : null}
    </li>
  )
}

export interface SettingsMenuProps {
  readonly entries: ReadonlyArray<SettingsEntry>
  /** The path of the entry shown as current. */
  readonly current: string
  readonly menu: ReadonlyArray<SettingsMenuGroup> | undefined
}

/**
 * The menu on the left of Settings, from a 720 px wide page: Daive's pages, then the plugins under
 * their name. It stays in view as the page scrolls, and scrolls on its own when longer than the
 * window, the current entry brought into view.
 */
export const SettingsMenu = ({ entries, current, menu }: SettingsMenuProps) => {
  const t = useT(SettingsWebMessages)
  const plugins = useId()
  const nav = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const node = nav.current
    const here = node?.querySelector<HTMLElement>("[aria-current=page]")
    if (node == null || here == null) return
    const top = here.offsetTop - node.offsetTop
    if (top < node.scrollTop || top + here.offsetHeight > node.scrollTop + node.clientHeight)
      node.scrollTop = top - node.clientHeight / 3
  }, [current])
  const core = entries.filter((entry) => entry.group === "core")
  const others = entries.filter((entry) => entry.group === "plugins")
  return (
    <nav
      ref={nav}
      aria-label={t("menu")}
      className="sticky top-4 hidden max-h-[calc(var(--page-frame-height,100vh)-2rem)] w-56 shrink-0 self-start overflow-y-auto overscroll-contain pb-4 [scrollbar-width:thin] @[720px]/settings:block"
    >
      <ul className="flex flex-col gap-px">
        {core.map((entry) => (
          <Entry
            key={entry.path}
            entry={entry}
            current={entry.path === current}
            menu={entry.path === current ? menu : undefined}
          />
        ))}
      </ul>
      {others.length === 0 ? null : (
        <>
          <p id={plugins} className={cx("mt-5 mb-1 px-2.5", GROUP_LABEL)}>
            {t("plugins")}
          </p>
          <ul aria-labelledby={plugins} className="flex flex-col gap-px">
            {others.map((entry) => (
              <Entry
                key={entry.path}
                entry={entry}
                current={entry.path === current}
                menu={entry.path === current ? menu : undefined}
              />
            ))}
          </ul>
        </>
      )}
    </nav>
  )
}

/**
 * Below 720 px, the menu as buttons above the page: the page shown, which opens every page of
 * Settings (with a filter), then the place of its own menu, if it has one.
 */
export const SettingsMenuButtons = ({ entries, current, menu }: SettingsMenuProps) => {
  const t = useT(SettingsWebMessages)
  const [filter, setFilter] = useState("")
  const here = entries.find((entry) => entry.path === current)
  const shown = entries.filter((entry) => matchesMenuFilter(filter, entry.label))
  const toItem = (entry: SettingsEntry): MenuEntry => ({
    key: entry.path,
    label: entry.label,
    icon: entry.icon,
    checked: entry.path === current,
    onSelect: () => navigate(entry.path),
  })
  const core = shown.filter((entry) => entry.group === "core")
  const others = shown.filter((entry) => entry.group === "plugins")
  const pages: ReadonlyArray<MenuEntry> = [
    ...core.map(toItem),
    ...(others.length === 0
      ? []
      : [
          ...(core.length === 0 ? [] : [{ type: "separator" as const, key: "plugins-line" }]),
          { type: "label" as const, key: "plugins", label: t("plugins") },
          ...others.map(toItem),
        ]),
  ]
  const groups = menu ?? []
  const place = groups.flatMap((group) => group.items).find((item) => item.current)
  const places: ReadonlyArray<MenuEntry> = groups.flatMap((group, index) => [
    ...(index === 0 ? [] : [{ type: "separator" as const, key: `${group.key}-line` }]),
    ...(group.label === undefined
      ? []
      : [{ type: "label" as const, key: `${group.key}-label`, label: group.label }]),
    ...group.items.map(
      (item): MenuEntry => ({
        key: `${group.key}:${item.key}`,
        label: item.label,
        icon: item.icon,
        checked: item.current,
        onSelect: item.onSelect,
      }),
    ),
    ...(group.action === undefined
      ? []
      : [
          {
            key: `${group.key}:action`,
            label: group.action.label,
            icon: group.action.icon,
            onSelect: group.action.onSelect,
          },
        ]),
  ])
  return (
    <div className="flex flex-wrap items-center gap-2 @[720px]/settings:hidden">
      <Menu
        aria-label={t("menu")}
        trigger={
          <Button icon={here?.icon} iconEnd={ChevronDown}>
            {here?.label ?? t("menu")}
          </Button>
        }
        items={pages}
        filter={{ value: filter, onChange: setFilter, placeholder: t("filterMenu") }}
        onOpenChange={(open) => {
          if (!open) setFilter("")
        }}
      />
      {places.length === 0 ? null : (
        <Menu
          aria-label={t("pageMenu")}
          trigger={
            <Button variant="ghost" icon={place?.icon} iconEnd={ChevronDown}>
              {place?.label ?? t("pageMenu")}
            </Button>
          }
          items={places}
        />
      )}
    </div>
  )
}
