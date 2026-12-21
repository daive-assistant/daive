import type { GitStatus, Workspace, Worktree } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Disclosure, GroupLabel, IconButton, MiddleTruncate } from "@daive/sdk/ui"
import { Link } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ChevronRight, GitBranch, Radar, Trash } from "lucide-react"
import { useState } from "react"
import {
  checkoutDiffAtom,
  checkoutKey,
  checkoutsFilesAtom,
  workspaceGitAtom,
} from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import {
  type Lot,
  radarOf,
  removalBlockOf,
  STATUS_FILES_SHOWN,
  worktreePlaceOf,
  worktreeRouteOf,
} from "../model/workspacesModel.ts"
import { GitFiles } from "./GitFiles.tsx"
import { Distance } from "./GitPanel.tsx"
import { RemoveWorktreeDialog } from "./RemoveWorktreeDialog.tsx"

/** The folder's own checkout: its branch, its distance to its upstream, its changes to unfold. */
const MainLine = ({ status }: { readonly status: GitStatus }) => {
  const t = useT(WorkspacesWebMessages)
  const count = status.files.length
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-small text-secondary">
        <span className="inline-flex min-w-0 items-center gap-1 text-primary">
          <GitBranch aria-hidden className="size-3.5 shrink-0 text-tertiary" />
          <span className="truncate font-mono text-mono-sm">{status.branch ?? t("detached")}</span>
        </span>
        {status.upstream === null ? (
          <span className="text-tertiary">{t("noUpstream")}</span>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <Distance ahead={status.ahead} behind={status.behind} />
            <span className="font-mono text-mono-sm text-tertiary">{status.upstream}</span>
          </span>
        )}
        {count === 0 ? <span className="text-tertiary">{t("clean")}</span> : null}
      </div>
      {count === 0 ? null : (
        <Disclosure title={t("changedFiles", { count })}>
          <GitFiles
            files={status.files.slice(0, STATUS_FILES_SHOWN)}
            label={t("changedFiles", { count })}
          />
        </Disclosure>
      )}
    </div>
  )
}

/** A worktree's changed files, read when unfolded. */
const WorktreeFiles = ({
  workspace,
  branch,
}: {
  readonly workspace: string
  readonly branch: string
}) => {
  const t = useT(WorkspacesWebMessages)
  const diff = useAtomValue(checkoutDiffAtom(checkoutKey(workspace, branch)))
  if (AsyncResult.isInitial(diff)) {
    return <div aria-hidden className="h-5 w-48 animate-pulse rounded bg-sunken" />
  }
  if (!AsyncResult.isSuccess(diff)) {
    return <p className="text-small text-danger">{t("gitFailed")}</p>
  }
  const files = diff.value.files.map((file) => ({ path: file.path, code: file.status }))
  return (
    <div className="rounded-lg border border-subtle bg-sunken/50 px-3 py-2">
      <GitFiles files={files} label={t("changedFiles", { count: files.length })} />
    </div>
  )
}

/**
 * Another worktree of the repository in one full row: its folder, its branch and distance to the
 * default branch, its changes to unfold; then "Delete this worktree".
 */
const WorktreeLine = ({
  workspace,
  worktree,
  onRemove,
}: {
  readonly workspace: Workspace
  readonly worktree: Worktree
  readonly onRemove: () => void
}) => {
  const t = useT(WorkspacesWebMessages)
  const [open, setOpen] = useState(false)
  const branch = worktree.branch
  const dirty = worktree.dirty ?? 0
  const block = removalBlockOf(worktree)
  const place = worktreePlaceOf(workspace.path, worktree.path)
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-small">
        <button
          type="button"
          aria-expanded={open}
          aria-label={t("showChanges", { place })}
          disabled={dirty === 0 || branch === null}
          onClick={() => setOpen(!open)}
          className="flex size-5 shrink-0 items-center justify-center rounded text-tertiary hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-focus disabled:invisible"
        >
          <ChevronRight
            aria-hidden
            className={`size-3.5 transition-transform duration-fast ${open ? "rotate-90" : ""}`}
          />
        </button>
        {branch === null ? (
          <MiddleTruncate text={place} className="min-w-0 font-mono text-mono-sm text-primary" />
        ) : (
          <Link
            to={worktreeRouteOf(workspace.id, branch)}
            className="min-w-0 truncate font-mono text-mono-sm text-primary hover:text-accent hover:underline"
            title={worktree.path}
          >
            {place}
          </Link>
        )}
        <span className="inline-flex min-w-0 items-center gap-1 text-secondary">
          <GitBranch aria-hidden className="size-3.5 shrink-0 text-tertiary" />
          <span className="truncate font-mono text-mono-sm">{branch ?? t("detached")}</span>
        </span>
        {worktree.ahead === null || worktree.behind === null ? null : (
          <span className="inline-flex items-center gap-1.5">
            <Distance ahead={worktree.ahead} behind={worktree.behind} />
            {workspace.defaultBranch === null ? null : (
              <span className="font-mono text-mono-sm text-tertiary">
                {workspace.defaultBranch}
              </span>
            )}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {worktree.dirty === null ? null : (
            <span className={dirty === 0 ? "text-tertiary" : "text-waiting"}>
              {dirty === 0 ? t("clean") : t("dirtyCount", { count: dirty })}
            </span>
          )}
          {branch === null ? null : (
            <IconButton
              icon={Trash}
              size="sm"
              label={t("removeWorktree")}
              disabledReason={
                block === "notOwned"
                  ? t("removeOnlyOwned")
                  : block === "locked"
                    ? t("removeLocked")
                    : undefined
              }
              onClick={onRemove}
              className="text-tertiary hover:text-danger"
            />
          )}
        </span>
      </div>
      {open && branch !== null ? (
        <div className="pl-8">
          <WorktreeFiles workspace={workspace.id} branch={branch} />
        </div>
      ) : null}
    </li>
  )
}

/**
 * The conflict radar: the files changed in more than one copy of the repository, which would
 * conflict once merged. Reads the changes of the worktrees that have some.
 */
const ConflictRadar = ({
  workspace,
  status,
  worktrees,
}: {
  readonly workspace: Workspace
  readonly status: GitStatus
  readonly worktrees: ReadonlyArray<Worktree>
}) => {
  const t = useT(WorkspacesWebMessages)
  const dirty = worktrees.filter(
    (one) => one.branch !== null && !one.prunable && (one.dirty ?? 0) > 0,
  )
  const read = useAtomValue(
    checkoutsFilesAtom(dirty.map((one) => checkoutKey(workspace.id, one.branch)).join("\n")),
  )
  const reading = read.some(({ result }) => AsyncResult.isInitial(result))
  const filesOf = (branch: string): ReadonlyArray<string> => {
    const found = read.find(({ key }) => key === checkoutKey(workspace.id, branch))
    return found !== undefined && AsyncResult.isSuccess(found.result)
      ? found.result.value.files.map((file) => file.path)
      : []
  }
  const lots: ReadonlyArray<Lot> = [
    { label: status.branch ?? t("detached"), files: status.files.map((file) => file.path) },
    ...worktrees.flatMap((one) =>
      one.branch === null || one.prunable
        ? []
        : [{ label: one.branch, files: filesOf(one.branch) }],
    ),
  ]
  const radar = radarOf(lots)
  return (
    <div className="flex flex-col gap-1.5">
      <GroupLabel>
        <span className="inline-flex items-center gap-1.5">
          <Radar aria-hidden className="size-3.5" />
          {/* No number here: beside a title it would read as conflicts, not copies compared. */}
          {t("radarTitle")}
        </span>
      </GroupLabel>
      {reading ? (
        <p className="text-small text-tertiary">{t("radarReading")}</p>
      ) : radar.shared.length === 0 ? (
        <p className="text-small text-secondary">{t("radarNone", { count: radar.compared })}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {radar.shared.map((one) => (
            <li key={one.path} className="flex min-w-0 items-center gap-2 text-small text-waiting">
              <MiddleTruncate text={one.path} className="min-w-0 font-mono text-mono-sm" />
              <span className="shrink-0">{t("radarShared", { lots: one.lots.join(", ") })}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * A git workspace on the workspaces page, as a card: its own checkout, its other worktrees in
 * full rows, and the conflict radar between them.
 */
export const RepositoryCard = ({ workspace }: { readonly workspace: Workspace }) => {
  const t = useT(WorkspacesWebMessages)
  const git = useAtomValue(workspaceGitAtom(workspace.id))
  const [removing, setRemoving] = useState<{
    readonly path: string
    readonly branch: string
    readonly answering: ReadonlyArray<number>
  } | null>(null)
  if (!AsyncResult.isSuccess(git)) {
    return (
      <div className="rounded-xl border border-default bg-raised px-4 py-3 shadow-xs">
        <div className="h-5 w-64 animate-pulse rounded bg-sunken" aria-hidden />
      </div>
    )
  }
  const { status, worktrees } = git.value
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-default bg-raised px-4 py-3 shadow-xs">
      {status === null ? (
        <span className="text-small text-tertiary">{t("unreadableHint")}</span>
      ) : (
        <MainLine status={status} />
      )}
      {worktrees.length === 0 ? null : (
        <div className="flex flex-col gap-1.5 border-t border-subtle pt-3">
          <GroupLabel>
            {t("otherWorktrees")}{" "}
            <span className="font-normal text-tertiary">{worktrees.length}</span>
          </GroupLabel>
          <ul aria-label={t("worktreesList")} className="flex flex-col gap-1.5">
            {worktrees.map((worktree) => (
              <WorktreeLine
                key={worktree.path}
                workspace={workspace}
                worktree={worktree}
                onRemove={() =>
                  worktree.branch === null
                    ? undefined
                    : setRemoving({
                        path: worktree.path,
                        branch: worktree.branch,
                        answering: worktree.answering,
                      })
                }
              />
            ))}
          </ul>
        </div>
      )}
      {worktrees.length === 0 || status === null ? null : (
        <div className="border-t border-subtle pt-3">
          <ConflictRadar workspace={workspace} status={status} worktrees={worktrees} />
        </div>
      )}
      <RemoveWorktreeDialog
        workspace={workspace.id}
        worktree={removing}
        onOpenChange={(open) => {
          if (!open) setRemoving(null)
        }}
      />
    </div>
  )
}
