import { useT, useText } from "@daive/sdk/i18n/react"
import { CopyButton, MiddleTruncate, Page, PageHeader } from "@daive/sdk/ui"
import { pluginsAtom, routeOf, useCoreRoutes, usePath, useSlots } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Puzzle } from "lucide-react"
import { type ReactNode, useId } from "react"
import { appInfoAtom } from "../data/appInfo.ts"
import { SettingsWebMessages } from "../messages.ts"
import { settingsFileOf } from "../model/files.ts"
import {
  type SettingsEntry,
  SettingsMenu,
  SettingsMenuButtons,
  type SettingsMenuGroup,
} from "./SettingsMenu.tsx"
import { usePluginTabs } from "./usePluginTabs.ts"

export interface SettingsFrameProps {
  /** The page's name: its heading, and the window's title ("Interface · Settings"). */
  readonly title: ReactNode
  /** The page's one-line intro, under its heading. */
  readonly description?: ReactNode
  /** The entry of the menu shown as current; the route shown without it. */
  readonly current?: string
  /**
   * The page's own menu (the sections of a long page): under its entry in the menu on the left,
   * rather than a second column in the page.
   */
  readonly menu?: ReadonlyArray<SettingsMenuGroup> | undefined
  /** Beside the heading, on the right: a search, "Add". */
  readonly actions?: ReactNode
  /** `false`: the page draws its own heading (a workspace, with its icon and the way back). */
  readonly showTitle?: boolean
  readonly children: ReactNode
}

/** Where Daive keeps its settings, in the header of every page: the path in mono, copyable. */
const SettingsFile = () => {
  const t = useT(SettingsWebMessages)
  const info = useAtomValue(appInfoAtom)
  if (!AsyncResult.isSuccess(info)) return <>{t("headerDescription")}…</>
  const path = settingsFileOf(info.value.home)
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="shrink-0">{t("headerDescription")}</span>
      <MiddleTruncate text={path} segments={2} className="font-mono text-mono-sm text-primary" />
      <CopyButton value={path} />
    </span>
  )
}

/** The entries of the menu: the core's pages, then one per plugin that runs and has settings. */
const useEntries = (current: string): ReadonlyArray<SettingsEntry> => {
  const text = useText()
  const routes = useCoreRoutes()
  const plugins = useAtomValue(pluginsAtom)
  const { navigation } = useSlots()
  // A plugin has an entry when it declares settings or brings its own section; while the
  // settings are read, every plugin that runs keeps its place.
  const withSettings = usePluginTabs()
  const core = routes
    .flatMap((route) =>
      route.settingsTab === undefined ? [] : [{ pattern: route.pattern, tab: route.settingsTab }],
    )
    .toSorted((a, b) => a.tab.order - b.tab.order)
    .map(
      ({ pattern, tab }): SettingsEntry => ({
        path: pattern,
        label: text(tab.label),
        icon: tab.icon,
        group: "core",
      }),
    )
  const active = AsyncResult.isSuccess(plugins)
    ? plugins.value.filter(
        ({ manifest, state }) =>
          state === "active" &&
          (withSettings === null ||
            withSettings.has(manifest.id) ||
            `/settings/plugins/${manifest.id}` === current),
      )
    : []
  const iconOf = (plugin: string) =>
    navigation.find((entry) => entry.plugin === plugin)?.value.icon ?? Puzzle
  return [
    ...core,
    ...active
      .toSorted((a, b) => a.manifest.name.localeCompare(b.manifest.name))
      .map(
        ({ manifest }): SettingsEntry => ({
          path: `/settings/plugins/${manifest.id}`,
          label: manifest.name,
          icon: iconOf(manifest.id),
          group: "plugins",
        }),
      ),
  ]
}

/**
 * The frame of every Settings page: "Settings" and where they are saved, then a menu on the left
 * and the page beside it. The menu lists the core's pages (the routes with `settingsTab`, so that
 * a feature adds its own from its `routes.ts`), then under "Plugins" one per plugin that runs and
 * declares settings or brings its own `settingsSection`, with the icon of its first sidebar entry,
 * by name. A page with a menu of its own shows it under its entry. On a narrow panel the menu
 * folds into buttons above the page.
 */
export const SettingsFrame = ({
  title,
  description,
  current,
  menu,
  actions,
  showTitle = true,
  children,
}: SettingsFrameProps) => {
  const t = useT(SettingsWebMessages)
  const path = routeOf(usePath())
  const selected = current ?? path
  const entries = useEntries(selected)
  const heading = useId()
  return (
    <Page
      header={
        <PageHeader
          title={t("title")}
          documentTitle={typeof title === "string" ? `${title} · ${t("title")}` : t("title")}
          description={<SettingsFile />}
          sticky={false}
        />
      }
    >
      <div className="@container/settings">
        <div className="flex flex-col gap-6 @[720px]/settings:flex-row @[720px]/settings:gap-10">
          <SettingsMenu entries={entries} current={selected} menu={menu} />
          <section
            aria-labelledby={showTitle ? heading : undefined}
            className="flex min-w-0 flex-1 flex-col gap-4"
          >
            <SettingsMenuButtons entries={entries} current={selected} menu={menu} />
            {showTitle ? (
              <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <h2 id={heading} className="text-display-sm text-primary">
                    {title}
                  </h2>
                  {description === undefined ? null : (
                    <p className="max-w-prose text-body text-secondary">{description}</p>
                  )}
                </div>
                {actions === undefined ? null : (
                  <div className="flex flex-wrap items-center gap-2">{actions}</div>
                )}
              </header>
            ) : null}
            {children}
          </section>
        </div>
      </div>
    </Page>
  )
}
