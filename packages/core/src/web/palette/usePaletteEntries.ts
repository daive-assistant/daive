import { useT, useText } from "@daive/sdk/i18n/react"
import { heldSessionsAtom, navigate, useCoreRoutes, workspacesAtom } from "@daive/sdk/web"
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
  PanelLeft,
  Plus,
  Settings,
  Sun,
  TriangleExclamationPoint,
} from "lucide-react"
import { useMemo } from "react"
import {
  markNotificationsReadAtom,
  NotificationsWebMessages,
  unreadCountAtom,
} from "../features/notifications/index.ts"
import { ShellMessages } from "../messages.ts"
import { coreNav } from "../nav/sections.ts"
import { SIDEBAR_PLACES, sidebarSections } from "../nav/sidebar.ts"
import { useCategoryOf } from "../nav/useCategoryOf.ts"
import { useNavigation } from "../nav/useNavigation.ts"
import { shortcutSheetAtom } from "../shell/state.ts"
import { useToggleSidebar } from "../shell/useToggleSidebar.ts"
import { NEW_SESSION_ROUTE } from "../shortcuts/model/bindings.ts"
import { useSetTheme } from "../theme/theme.ts"
import { type Entry, entry } from "./entries.ts"

/** Where "Add a workspace" leads: the workspaces page, its dialog open. */
const ADD_WORKSPACE_ROUTE = "/workspaces?add=1"

/** The core's providers of the palette, as entries to search. */
export interface PaletteEntries {
  readonly pages: ReadonlyArray<Entry>
  readonly sessions: ReadonlyArray<Entry>
  readonly workspaces: ReadonlyArray<Entry>
  readonly commands: ReadonlyArray<Entry>
  readonly create: ReadonlyArray<Entry>
}

const lastSegment = (path: string) => path.split("/").filter(Boolean).at(-1) ?? path

/**
 * The pages of the sidebar and the tabs of Settings, the sessions Daive holds and its workspaces
 * (both from the SDK's atoms: a server that does not serve them lists none), and the core's
 * commands.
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
    const newSession = command(
      "newSession",
      t("cmdNewSession"),
      Plus,
      () => navigate(NEW_SESSION_ROUTE),
      "C",
    )
    const addWorkspace = command("addWorkspace", t("cmdAddWorkspace"), FolderPlus, () =>
      navigate(ADD_WORKSPACE_ROUTE),
    )
    const commands = [
      newSession,
      addWorkspace,
      command("themeSystem", t("cmdThemeSystem"), Monitor, () => void setTheme("system")),
      command("themeLight", t("cmdThemeLight"), Sun, () => void setTheme("light")),
      command("themeDark", t("cmdThemeDark"), Moon, () => void setTheme("dark")),
      command("sidebar", t("cmdToggleSidebar"), PanelLeft, toggleSidebar, "Mod+B"),
      command("shortcuts", t("cmdShortcuts"), Keyboard, () => setSheet(true), "?"),
      command("notifications", tn("cmdOpen"), Bell, () => navigate("/notifications")),
      // Only while something is unread: a command that does nothing is not offered.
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
      commands,
      create: [newSession, addWorkspace],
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
  ])
}
