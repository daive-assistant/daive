import { useT } from "@daive/sdk/i18n/react"
import { Banner, Checkbox, ConfirmDialog } from "@daive/sdk/ui"
import { useAtomSet } from "@effect/atom-react"
import { useEffect, useState } from "react"
import { removeWorktreeAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { worktreeLabelOf } from "../model/workspacesModel.ts"
import { describeThrown, refusalOf } from "./refusal.tsx"

/**
 * "Delete the worktree abc-12?": what Daive deletes and when it refuses. A refusal
 * of the server shows inside the dialog, which stays open. With `forcible`, a box lets the person
 * delete it anyway, work lost: the server still refuses while a session works in it.
 */
export const RemoveWorktreeDialog = ({
  workspace,
  worktree,
  forcible = false,
  onOpenChange,
  onRemoved,
}: {
  readonly workspace: string
  /**
   * The worktree to delete (`branch: null`: detached), with its ports something answers on (a
   * warning that does not block); `null` closes the dialog.
   */
  readonly worktree: {
    readonly path: string
    readonly branch: string | null
    readonly answering?: ReadonlyArray<number>
  } | null
  /** Offers "Delete even if work would be lost". */
  readonly forcible?: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onRemoved?: () => void
}) => {
  const t = useT(WorkspacesWebMessages)
  const remove = useAtomSet(removeWorktreeAtom, { mode: "promiseExit" })
  const [force, setForce] = useState(false)
  const open = worktree !== null
  useEffect(() => {
    if (open) setForce(false)
  }, [open])
  const path = worktree?.path ?? ""
  const branch = worktree?.branch ?? null
  const answering = worktree?.answering ?? []
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      tone="danger"
      title={t("removeWorktreeTitle", {
        branch: worktree === null ? "" : worktreeLabelOf(worktree),
      })}
      body={
        <div className="flex flex-col gap-3">
          <p className="text-body text-secondary [overflow-wrap:anywhere]">
            {branch === null
              ? t("removeDetachedBody", { path })
              : t("removeWorktreeBody", { path, branch })}
          </p>
          {answering.length === 0 ? null : (
            <Banner tone="warning">{t("removeAnswering", { ports: answering.join(", ") })}</Banner>
          )}
          {forcible ? (
            <Checkbox
              checked={force}
              onChange={setForce}
              label={t("removeForce")}
              description={t("removeForceHint")}
            />
          ) : null}
        </div>
      }
      confirmLabel={t("removeWorktreeConfirm")}
      describeError={describeThrown}
      onConfirm={async () => {
        if (worktree === null) return
        const exit = await remove({
          payload: {
            workspace,
            branch: worktree.branch,
            path: worktree.path,
            ...(force ? { force: true } : {}),
          },
        })
        const refusal = refusalOf(exit)
        if (refusal !== null) throw refusal.message
        onRemoved?.()
      }}
    />
  )
}
