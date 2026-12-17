import type { Workspace } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { Plus } from "lucide-react"
import { newSession } from "../../catalog/index.ts"
import { WorkspacesWebMessages } from "../messages.ts"

/**
 * "New session": the launch dialog of the core's session action on the workspace, where I name it,
 * pick its mode and model and maybe write its first message; once launched, its page opens.
 */
export const NewSessionButton = ({
  workspace,
  size,
  variant = "primary",
}: {
  readonly workspace: Workspace
  readonly size?: "sm" | "md"
  readonly variant?: "primary" | "secondary"
}) => {
  const t = useT(WorkspacesWebMessages)
  return (
    <Button
      variant={variant}
      icon={Plus}
      size={size}
      disabledReason={workspace.available ? undefined : t("newSessionUnavailable")}
      onClick={() => newSession(workspace.id)}
    >
      {t("newSession")}
    </Button>
  )
}
