import { useT, useText } from "@daive/sdk/i18n/react"
import { Menu, type MenuEntry, StatusDot } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ChevronsUpDown, RefreshCw, Settings2 } from "lucide-react"
import { SyncWebMessages, useSyncLine } from "../features/sync/index.ts"
import { ShellMessages } from "../messages.ts"
import { isCurrent, type SidebarEntry } from "../nav/sidebar.ts"
import { THEMES } from "../theme/interface.ts"
import { themeAtom, useSetTheme } from "../theme/theme.ts"
import { appInfoAtom } from "./appInfo.ts"

const DATA_SOURCES = "/settings/data-sources"

/**
 * The menu at the foot of the sidebar, opening upwards: the core's entries of the foot (Plugins,
 * Settings), how the data sources are doing, and the theme. Its button names the project this
 * Daive runs, with a dot for the state of the data sources, and is lit on the pages it leads to.
 * `rail`: an icon and the dot.
 */
export const SidebarMenu = ({
  mode,
  entries,
  path,
}: {
  readonly mode: "full" | "rail"
  readonly entries: ReadonlyArray<SidebarEntry>
  readonly path: string
}) => {
  const t = useT(ShellMessages)
  const sync = useT(SyncWebMessages)
  const text = useText()
  const info = useAtomValue(appInfoAtom)
  const theme = useAtomValue(themeAtom)
  const setTheme = useSetTheme()
  const sources = useSyncLine()
  const project = AsyncResult.isSuccess(info) ? info.value.project : null
  const current = entries.some((entry) => isCurrent(entry.match, path))
  const themes = { system: t("themeSystem"), light: t("themeLight"), dark: t("themeDark") }
  const items: ReadonlyArray<MenuEntry> = [
    ...entries.map((entry) => ({
      key: entry.key,
      label: text(entry.label),
      icon: entry.icon,
      href: hrefOf(entry.path),
    })),
    ...(sources === null
      ? []
      : [
          {
            key: "data-sources",
            label: sync("title"),
            icon: RefreshCw,
            href: hrefOf(DATA_SOURCES),
            description: (
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="flex">
                  <StatusDot tone={sources.tone} label="" size={6} />
                </span>
                {sources.line}
              </span>
            ),
          },
        ]),
    { type: "separator", key: "theme-line" },
    { type: "label", key: "theme", label: t("theme") },
    ...THEMES.map((one) => ({
      key: `theme-${one}`,
      label: themes[one],
      checked: one === theme,
      onSelect: () => void setTheme(one),
    })),
  ]
  const label = project === null ? t("menu") : t("menuLabel", { project: project.name })
  const full = mode === "full"
  return (
    <>
      <Menu
        items={items}
        side={full ? "top" : "right"}
        align={full ? "start" : "end"}
        aria-label={label}
        className={full ? "w-56" : undefined}
        trigger={
          <button
            type="button"
            aria-label={sources === null ? label : `${label}. ${sources.line}`}
            title={full ? project?.root : label}
            className={`relative flex h-9 min-w-0 items-center rounded-lg text-body font-medium transition-colors duration-fast outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
              full ? "flex-1 gap-2.5 px-2.5" : "w-10 justify-center"
            } ${
              current
                ? "bg-raised text-primary shadow-xs ring-1 ring-default dark:bg-hover dark:ring-strong/60"
                : "text-neutral hover:bg-default/60 hover:text-primary data-[state=open]:bg-default/60 dark:text-secondary"
            }`}
          >
            <span className="relative flex shrink-0">
              <Settings2
                aria-hidden
                className={`size-4 ${current ? "text-accent" : "text-tertiary"}`}
              />
              {sources === null ? null : (
                <span
                  aria-hidden
                  className="absolute -right-1 -bottom-1 flex rounded-full ring-2 ring-canvas"
                >
                  <StatusDot tone={sources.tone} label="" size={6} />
                </span>
              )}
            </span>
            {full ? (
              <>
                <span className="min-w-0 flex-1 truncate text-left">
                  {project?.name ?? t("menu")}
                </span>
                <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 text-tertiary" />
              </>
            ) : null}
          </button>
        }
      />
      {/* A source that stops answering is said at once, the menu closed. */}
      <span role="status" className="sr-only">
        {sources?.line}
      </span>
    </>
  )
}
