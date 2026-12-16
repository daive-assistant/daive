import type { Workspace } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { KindIcon } from "@daive/sdk/ui"
import { Folder, FolderGit2, FolderX } from "lucide-react"
import { WorkspacesWebMessages } from "../messages.ts"

/** A workspace's mark: a repository (violet), a plain folder, or a folder not there (amber). */
export const WorkspaceIcon = ({
  workspace,
  size = 24,
}: {
  readonly workspace: Workspace
  readonly size?: 20 | 24 | 32 | 36
}) => {
  const t = useT(WorkspacesWebMessages)
  if (!workspace.available) {
    return <KindIcon icon={FolderX} tint="amber" size={size} label={t("unavailable")} />
  }
  return workspace.kind === "git" ? (
    <KindIcon icon={FolderGit2} tint="violet" size={size} label={t("kindGit")} />
  ) : (
    <KindIcon icon={Folder} tint="stone" size={size} label={t("kindFolder")} />
  )
}
