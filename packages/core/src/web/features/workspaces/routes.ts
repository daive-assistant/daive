import type { CoreRoute } from "@daive/sdk/web"
import { FolderGit2 } from "lucide-react"
import { lazy } from "react"
import { WorkspacesWebMessages } from "./messages.ts"

const WorkspacesPage = lazy(() => import("./pages/WorkspacesPage.tsx"))
const WorkspacePage = lazy(() => import("./pages/WorkspacePage.tsx"))
const WorktreePage = lazy(() => import("./pages/WorktreePage.tsx"))
const WorkspacesSettingsTab = lazy(() => import("./pages/WorkspacesSettingsTab.tsx"))
const WorkspaceSettingsTab = lazy(() => import("./pages/WorkspaceSettingsTab.tsx"))

/** The workspaces list, a workspace, a worktree, and their Settings tabs. */
export const routes: ReadonlyArray<CoreRoute> = [
  { pattern: "/workspaces", page: WorkspacesPage, title: WorkspacesWebMessages.text("title") },
  {
    pattern: "/workspaces/:id",
    page: WorkspacePage,
    title: WorkspacesWebMessages.text("workspace"),
  },
  {
    pattern: "/workspaces/:id/worktrees/*",
    page: WorktreePage,
    title: WorkspacesWebMessages.text("worktree"),
  },
  {
    pattern: "/settings/workspaces",
    page: WorkspacesSettingsTab,
    title: WorkspacesWebMessages.text("settingsTab"),
    settingsTab: { label: WorkspacesWebMessages.text("settingsTab"), order: 40, icon: FolderGit2 },
  },
  {
    pattern: "/settings/workspaces/:id",
    page: WorkspaceSettingsTab,
    title: WorkspacesWebMessages.text("settingsWorkspace"),
  },
]
