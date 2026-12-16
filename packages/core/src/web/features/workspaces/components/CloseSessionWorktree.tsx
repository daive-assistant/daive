import type { Session, Text, Worktree } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { RadioGroup } from "@daive/sdk/ui"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useId } from "react"
import { noWorkspaceGitAtom, removeWorktreeAtom, workspaceGitAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { folderNameOf, ownedWorktreeOf } from "../model/workspacesModel.ts"
import { refusalOf } from "./refusal.tsx"

/** What "Close the session" does with the worktree the session works in. */
export type WorktreeChoice = "keep" | "remove" | "review"

/** The worktree Daive created that `session` works in, if any, as git says it now. */
export const useSessionWorktree = (session: Session): Worktree | null => {
  const git = useAtomValue(
    session.workspace === null ? noWorkspaceGitAtom : workspaceGitAtom(session.workspace),
  )
  if (!AsyncResult.isSuccess(git)) return null
  return ownedWorktreeOf(git.value.worktrees, session.cwd) ?? null
}

/**
 * Deletes the worktree and its branch, as "Delete the worktree and its branch" chose; gives the
 * refusal's sentence when the server refuses ("nothing is lost"), `null` when it is gone.
 */
export const useRemoveSessionWorktree = (): ((
  workspace: string,
  worktree: Worktree,
) => Promise<Text | null>) => {
  const remove = useAtomSet(removeWorktreeAtom, { mode: "promiseExit" })
  return async (workspace, worktree) => {
    if (worktree.branch === null) return null
    const exit = await remove({
      payload: { workspace, branch: worktree.branch, path: worktree.path },
    })
    return refusalOf(exit)?.message ?? null
  }
}

/**
 * The content of the close-session dialog when the session works in a worktree Daive created:
 * where it works, and three choices as cards. The sessions feature owns the dialog, its buttons
 * and what "See the changes first" opens; it calls `useRemoveSessionWorktree` on "Close the
 * session" when the choice is `remove`.
 */
export const CloseSessionWorktree = ({
  worktree,
  value,
  onChange,
}: {
  readonly worktree: Worktree
  readonly value: WorktreeChoice
  readonly onChange: (choice: WorktreeChoice) => void
}) => {
  const t = useT(WorkspacesWebMessages)
  const label = useId()
  const dirty = worktree.dirty
  return (
    <div className="flex flex-col gap-4">
      <p className="text-body text-secondary">
        {t("closeWorktreeIntro", {
          folder: folderNameOf(worktree.path),
          branch: worktree.branch ?? t("detached"),
        })}
      </p>
      <span id={label} className="sr-only">
        {t("closeChoice")}
      </span>
      <RadioGroup<WorktreeChoice>
        aria-labelledby={label}
        variant="cards"
        value={value}
        onChange={onChange}
        options={[
          { value: "keep", label: t("closeKeep"), description: t("closeKeepDescription") },
          {
            value: "remove",
            label: t("closeRemove"),
            description: t("closeRemoveDescription"),
            disabledReason:
              dirty === null
                ? t("closeRemoveUnread")
                : dirty > 0
                  ? t("closeRemoveDirty", { count: dirty })
                  : undefined,
          },
          { value: "review", label: t("closeReview"), description: t("closeReviewDescription") },
        ]}
      />
    </div>
  )
}
