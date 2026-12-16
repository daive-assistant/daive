import type { CoreNavEntry } from "@daive/sdk/web"
import { FolderGit2, Plus } from "lucide-react"
import { SidebarWorkspaces } from "./components/SidebarWorkspaces.tsx"
import { WorkspacesWebMessages } from "./messages.ts"

/** Workspaces, in Work: the workspaces under it once unfolded, and "+" to add one. */
export const nav: ReadonlyArray<CoreNavEntry> = [
  {
    label: WorkspacesWebMessages.text("title"),
    icon: FolderGit2,
    path: "/workspaces",
    category: "work",
    order: 10,
    match: "/workspaces",
    children: SidebarWorkspaces,
    action: { label: WorkspacesWebMessages.text("add"), icon: Plus, to: "/workspaces?add=1" },
  },
]
