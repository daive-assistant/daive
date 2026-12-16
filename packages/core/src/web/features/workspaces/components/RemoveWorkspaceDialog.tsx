import type { Workspace } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { ConfirmDialog } from "@daive/sdk/ui"
import { useAtomSet } from "@effect/atom-react"
import { removeWorkspaceAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { describeThrown, refusalOf } from "./refusal.tsx"

/** "Remove api from Daive?": Daive forgets it; nothing on disk is touched. */
export const RemoveWorkspaceDialog = ({
  workspace,
  onOpenChange,
  onRemoved,
}: {
  /** The workspace to remove; `null` closes the dialog. */
  readonly workspace: Workspace | null
  readonly onOpenChange: (open: boolean) => void
  readonly onRemoved?: () => void
}) => {
  const t = useT(WorkspacesWebMessages)
  const remove = useAtomSet(removeWorkspaceAtom, { mode: "promiseExit" })
  return (
    <ConfirmDialog
      open={workspace !== null}
      onOpenChange={onOpenChange}
      tone="danger"
      title={t("removeTitle", { name: workspace?.name ?? "" })}
      body={
        <p className="text-body text-secondary">
          {t("removeBody", { path: workspace?.path ?? "" })}
        </p>
      }
      confirmLabel={t("removeConfirm")}
      describeError={describeThrown}
      onConfirm={async () => {
        if (workspace === null) return
        const refusal = refusalOf(await remove({ payload: { id: workspace.id } }))
        if (refusal !== null) throw refusal.message
        onRemoved?.()
      }}
    />
  )
}
