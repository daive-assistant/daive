import { isSleeping } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  catalogAtom,
  heldSessionsAtom,
  matchPath,
  navigate,
  pluginsAtom,
  routeOf,
  useCoreRoutes,
  usePath,
  useSubjectLook,
  workspacesAtom,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  Bell,
  CheckCheck,
  FolderGit2,
  FolderPlus,
  Keyboard,
  MessagesSquare,
  Monitor,
  Moon,
  MoonStar,
  PanelLeft,
  Plus,
  Power,
  RefreshCw,
  Settings,
  Sun,
  SunMedium,
  TriangleExclamationPoint,
  Zap,
} from "lucide-react"
import { useMemo } from "react"
import { NEW_RULE_ROUTE } from "../features/automations/index.ts"
import {
  launch,
  newSession as openNewSession,
  paletteLaunchables,
} from "../features/catalog/index.ts"
import {
  markNotificationsReadAtom,
  NotificationsWebMessages,
  unreadCountAtom,
} from "../features/notifications/index.ts"
import { cancelSleepAtom, wakeSessionAtom } from "../features/sessions/index.ts"
import { ShellMessages } from "../messages.ts"
import { coreNav } from "../nav/sections.ts"
import { SIDEBAR_PLACES, sidebarSections } from "../nav/sidebar.ts"
import { useCategoryOf } from "../nav/useCategoryOf.ts"
import { useNavigation } from "../nav/useNavigation.ts"
import { reloadPluginAtom, restartDialogAtom } from "../plugins/reload.ts"
import { appInfoAtom } from "../shell/appInfo.ts"
import { shortcutSheetAtom } from "../shell/state.ts"
import { useToggleSidebar } from "../shell/useToggleSidebar.ts"
import { useSetTheme } from "../theme/theme.ts"
import { type Entry, entry } from "./entries.ts"

/** Where "Add a workspace" leads: the workspaces page, its dialog open. */
const ADD_WORKSPACE_ROUTE = "/workspaces?add=1"

/** The core's providers of the palette, as entries to search. */
export interface PaletteEntries {
  readonly pages: ReadonlyArray<Entry>
  readonly sessions: ReadonlyArray<Entry>
  readonly workspaces: ReadonlyArray<Entry>
  /** "Launch …": each action that launches from a workspace picked in the launch dialog. */
  readonly actions: ReadonlyArray<Entry>
  readonly commands: ReadonlyArray<Entry>
  readonly create: ReadonlyArray<Entry>
}

const lastSegment = (path: string) => path.split("/").filter(Boolean).at(-1) ?? path

/**
 * The pages of the sidebar and the tabs of Settings, the sessions Daive holds and its workspaces
 * (both from the SDK's atoms: a server that does not serve them lists none), the actions of the
 * catalog that launch from no target (each opens the launch dialog, never launches by itself),
 * and the core's commands.
 */
export const usePaletteEntries = (close: () => void): PaletteEntries => {
  const t = useT(ShellMessages)
  const text = useText()
  const navigation = useNavigation()
  const categoryOf = useCategoryOf()
  const routes = useCoreRoutes()
  const sessions = useAtomValue(heldSessionsAtom)
  const workspaces = useAtomValue(workspacesAtom)
  const setSheet = useAtomSet(shortcutSheetAtom)
  const setTheme = useSetTheme()
  const toggleSidebar = useToggleSidebar()
  const tn = useT(NotificationsWebMessages)
  const unread = useAtomValue(unreadCountAtom)
  const markRead = useAtomSet(markNotificationsReadAtom)
  const catalog = useAtomValue(catalogAtom)
  const lookOf = useSubjectLook()
  const plugins = useAtomValue(pluginsAtom)
  const info = useAtomValue(appInfoAtom)
  const reloadPlugin = useAtomSet(reloadPluginAtom)
  const openRestart = useAtomSet(restartDialogAtom)
  const wakeSession = useAtomSet(wakeSessionAtom)
  const cancelSleep = useAtomSet(cancelSleepAtom)
  // The session whose page is open, for what only it offers (its sleep).
  const path = usePath()
  const route = routeOf(path)
  const shownId =
    (matchPath("/sessions/:id", route) ?? matchPath("/sessions/:id/changes", route))?.id ?? null

  return useMemo((): PaletteEntries => {
    const go = (to: string) => () => {
      close()
      navigate(to)
    }
    const then = (run: () => void) => () => {
      close()
      run()
    }
    const allWorkspaces = AsyncResult.isSuccess(workspaces) ? workspaces.value : []
    const workspaceName = (id: string | null) =>
      id === null ? undefined : allWorkspaces.find((one) => one.id === id)?.name
    // Every page of the sidebar, in its order, folded categories too.
    const sections = sidebarSections(coreNav, navigation, categoryOf)
    const pages = SIDEBAR_PLACES.flatMap((place) => sections[place]).map((one) =>
      entry({
        id: `page:${one.path}`,
        label: text(one.label),
        icon: one.icon,
        kind: t("kindPage"),
        href: one.path,
        run: go(one.path),
      }),
    )
    const tabs = routes
      .filter((route) => route.settingsTab !== undefined && !route.pattern.includes(":"))
      .map((route) =>
        entry({
          id: `page:${route.pattern}`,
          label: t("settingsTab", { tab: text(route.settingsTab?.label ?? route.title) }),
          icon: Settings,
          kind: t("kindPage"),
          href: route.pattern,
          run: go(route.pattern),
        }),
      )
    const sessionEntries = (AsyncResult.isSuccess(sessions) ? sessions.value : []).map(
      (session) => {
        const workspace = workspaceName(session.workspace)
        const branch = session.worktree?.branch
        return entry(
          {
            id: `session:${session.id}`,
            label: session.title,
            icon: MessagesSquare,
            detail: [workspace, branch].filter(Boolean).join(" · ") || undefined,
            kind: t("kindSession"),
            href: `/sessions/${session.id}`,
            run: go(`/sessions/${session.id}`),
          },
          [workspace, branch],
        )
      },
    )
    const workspaceEntries = allWorkspaces.map((workspace) =>
      entry(
        {
          id: `workspace:${workspace.id}`,
          label: workspace.name,
          icon: workspace.available ? FolderGit2 : TriangleExclamationPoint,
          detail: workspace.available ? undefined : t("unavailable"),
          kind: t("kindWorkspace"),
          href: `/workspaces/${workspace.id}`,
          run: go(`/workspaces/${workspace.id}`),
        },
        [workspace.id, lastSegment(workspace.path)],
      ),
    )
    const command = (
      id: string,
      label: string,
      icon: Entry["icon"],
      run: () => void,
      shortcut?: string,
    ) =>
      entry({ id: `command:${id}`, label, icon, kind: t("kindCommand"), shortcut, run: then(run) })
    // The launch dialog of the core's session, on the workspace I used last.
    const newSession = command("newSession", t("cmdNewSession"), Plus, () => openNewSession(), "C")
    const addWorkspace = command("addWorkspace", t("cmdAddWorkspace"), FolderPlus, () =>
      navigate(ADD_WORKSPACE_ROUTE),
    )
    const newAutomation = command("newAutomation", t("cmdNewAutomation"), Zap, () =>
      navigate(NEW_RULE_ROUTE),
    )
    const launchables = AsyncResult.isSuccess(catalog)
      ? paletteLaunchables(
          catalog.value.launchables,
          AsyncResult.isSuccess(workspaces) ? workspaces.value : [],
        )
      : []
    const actions = launchables.map((launchable) => {
      const label = text(launchable.label)
      const description = text(launchable.description)
      return entry(
        {
          id: `launch:${launchable.subject.kind}:${launchable.subject.name}`,
          label: t("cmdLaunch", { action: label }),
          icon: lookOf(launchable.subject).icon,
          detail: description === "" ? undefined : description,
          kind: t("kindAction"),
          run: then(() => launch({ targets: [], subject: launchable.subject })),
        },
        [label, launchable.subject.name],
      )
    })
    // On the page of a session Claude put to sleep: wake it now, or cancel its wake-up.
    const shown =
      shownId === null || !AsyncResult.isSuccess(sessions)
        ? undefined
        : sessions.value.find((one) => one.id === shownId)
    const sleep = shown?.sleep ?? null
    const sleepCommands =
      shown === undefined || sleep === null
        ? []
        : [
            ...(isSleeping(sleep)
              ? [
                  command("wakeSession", t("cmdWakeSession"), SunMedium, () =>
                    wakeSession({ payload: { id: shown.id } }),
                  ),
                ]
              : []),
            command("cancelWake", t("cmdCancelWake"), MoonStar, () =>
              cancelSleep({ payload: { id: shown.id } }),
            ),
          ]
    const commands = [
      ...sleepCommands,
      newSession,
      addWorkspace,
      newAutomation,
      command("themeSystem", t("cmdThemeSystem"), Monitor, () => void setTheme("system")),
      command("themeLight", t("cmdThemeLight"), Sun, () => void setTheme("light")),
      command("themeDark", t("cmdThemeDark"), Moon, () => void setTheme("dark")),
      command("sidebar", t("cmdToggleSidebar"), PanelLeft, toggleSidebar, "Mod+B"),
      command("shortcuts", t("cmdShortcuts"), Keyboard, () => setSheet(true), "?"),
      command("notifications", tn("cmdOpen"), Bell, () => navigate("/notifications")),
      // Only while something is unread: a command that does nothing is not offered.
      // A plugin of the project's own, under a watched server: Reload swaps it as a save does.
      ...(AsyncResult.isSuccess(plugins) ? plugins.value : [])
        .filter((plugin) => plugin.reloadable === true)
        .map((plugin) =>
          command(
            `reload:${plugin.manifest.id}`,
            t("paletteReload", { name: plugin.manifest.name }),
            RefreshCw,
            () => reloadPlugin({ payload: { id: plugin.manifest.id } }),
          ),
        ),
      // Only when a `daive` command watches the server: it alone can start it again.
      ...(AsyncResult.isSuccess(info) && info.value.watched === true
        ? [command("restart", t("paletteRestart"), Power, () => openRestart(true))]
        : []),
      ...(unread > 0
        ? [
            command("markAllRead", tn("cmdMarkAllRead"), CheckCheck, () =>
              markRead({ payload: {} }),
            ),
          ]
        : []),
    ]
    return {
      pages: [...pages, ...tabs],
      sessions: sessionEntries,
      workspaces: workspaceEntries,
      actions,
      commands,
      create: [newSession, newAutomation, addWorkspace],
    }
  }, [
    close,
    t,
    text,
    navigation,
    categoryOf,
    routes,
    sessions,
    workspaces,
    setSheet,
    setTheme,
    toggleSidebar,
    tn,
    unread,
    markRead,
    catalog,
    lookOf,
    plugins,
    info,
    reloadPlugin,
    openRestart,
    shownId,
    wakeSession,
    cancelSleep,
  ])
}
