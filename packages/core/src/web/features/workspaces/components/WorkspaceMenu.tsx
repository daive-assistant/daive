import type { Workspace } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { IconButton, Menu } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { Copy, Ellipsis, Settings, Trash } from "lucide-react"
import { WorkspacesWebMessages } from "../messages.ts"

/** "⋯" of a workspace: its settings, its path, removing it from Daive. */
export const WorkspaceMenu = ({
  workspace,
  onRemove,
  size = "sm",
}: {
  readonly workspace: Workspace
  readonly onRemove: () => void
  readonly size?: "sm" | "md"
}) => {
  const t = useT(WorkspacesWebMessages)
  return (
    <Menu
      align="end"
      aria-label={t("more", { name: workspace.name })}
      trigger={
        <IconButton
          icon={Ellipsis}
          size={size}
          variant={size === "md" ? "secondary" : "ghost"}
          label={t("more", { name: workspace.name })}
        />
      }
      items={[
        {
          key: "settings",
          label: t("settingsWorkspace"),
          icon: Settings,
          href: hrefOf(`/settings/workspaces/${encodeURIComponent(workspace.id)}`),
        },
        {
          key: "copy",
          label: t("copyPath"),
          icon: Copy,
          onSelect: () => void navigator.clipboard?.writeText(workspace.path),
        },
        { type: "separator", key: "danger" },
        { key: "remove", label: t("remove"), icon: Trash, tone: "danger", onSelect: onRemove },
      ]}
    />
  )
}
