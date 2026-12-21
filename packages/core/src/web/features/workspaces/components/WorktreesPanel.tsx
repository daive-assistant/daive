import type { Session, Workspace, Worktree } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Card,
  Chip,
  EmptyState,
  IconButton,
  Menu,
  MiddleTruncate,
  Section,
  SkeletonRow,
  Tooltip,
  toast,
} from "@daive/sdk/ui"
import { Link, loadableOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { BrushCleaning, Copy, Ellipsis, GitBranch, GitFork, Lock, Trash } from "lucide-react"
import { useState } from "react"
import { RadarLine, WorktreeClash } from "../../radar/index.ts"
import { sessionsAtom } from "../../sessions/index.ts"
import { pruneWorktreesAtom, workspaceGitAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import {
  forcedRemovalBlockOf,
  prunableCountOf,
  type WorktreeMark,
  worktreeMarksOf,
  worktreePlaceOf,
  worktreeRouteOf,
} from "../model/workspacesModel.ts"
import { Distance } from "./GitPanel.tsx"
import { PreparedLine } from "./PreparedLine.tsx"
import { RemoveWorktreeDialog } from "./RemoveWorktreeDialog.tsx"
import { failureOf } from "./refusal.tsx"

const MarkChip = ({
  mark,
  worktree,
}: {
  readonly mark: WorktreeMark
  readonly worktree: Worktree
}) => {
  const t = useT(WorkspacesWebMessages)
  switch (mark) {
    case "gone":
      return (
        <Tooltip content={t("goneHint")}>
          <Chip tone="danger">{t("gone")}</Chip>
        </Tooltip>
      )
    case "unreadable":
      return (
        <Tooltip content={t("unreadableHint")}>
          <Chip tone="danger">{t("unreadable")}</Chip>
        </Tooltip>
      )
    case "locked":
      return (
        <Tooltip
          content={
            worktree.locked === null || worktree.locked === ""
              ? t("lockedNoReason")
              : t("lockedWhy", { reason: worktree.locked })
          }
        >
          <Chip tone="waiting" icon={Lock}>
            {t("locked")}
          </Chip>
        </Tooltip>
      )
  }
}

/** A worktree to delete: its folder and its branch (`null`: detached). */
type RemovalTarget = {
  readonly path: string
  readonly branch: string | null
  readonly answering: ReadonlyArray<number>
}

const WorktreeRow = ({
  workspace,
  worktree,
  sessions,
  onRemove,
}: {
  readonly workspace: Workspace
  readonly worktree: Worktree
  /** The sessions, to tell one at work in it; empty while they load (the server checks too). */
  readonly sessions: ReadonlyArray<Session>
  readonly onRemove: (target: RemovalTarget) => void
}) => {
  const t = useT(WorkspacesWebMessages)
  const branch = worktree.branch
  const block = forcedRemovalBlockOf(worktree, sessions)
  const marks = worktreeMarksOf(worktree)
  return (
    <li className="group/row relative flex flex-col gap-1.5 px-3 py-2.5 transition-colors hover:bg-hover">
      <div className="flex min-w-0 items-center gap-2">
        <GitBranch aria-hidden className="size-4 shrink-0 text-secondary" />
        {branch === null ? (
          <span className="min-w-0 flex-1 truncate text-body text-secondary">{t("detached")}</span>
        ) : (
          <Link
            to={worktreeRouteOf(workspace.id, branch)}
            className="min-w-0 flex-1 truncate font-mono text-mono text-primary after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline"
          >
            {branch}
          </Link>
        )}
        <div className="relative z-[1] flex shrink-0 items-center gap-1">
          <Menu
            align="end"
            aria-label={t("worktreeActions", { branch: branch ?? t("detached") })}
            trigger={
              <IconButton
                icon={Ellipsis}
                size="sm"
                label={t("worktreeActions", { branch: branch ?? t("detached") })}
              />
            }
            items={[
              {
                key: "copy",
                label: t("copyPath"),
                icon: Copy,
                onSelect: () => void navigator.clipboard?.writeText(worktree.path),
              },
              { type: "separator" as const, key: "danger" },
              {
                key: "remove",
                label: t("removeWorktree"),
                icon: Trash,
                tone: "danger" as const,
                disabledReason:
                  block === "gone"
                    ? t("removeGone")
                    : block === "busy"
                      ? t("removeBusy")
                      : undefined,
                onSelect: () =>
                  onRemove({ path: worktree.path, branch, answering: worktree.answering }),
              },
            ]}
          />
        </div>
      </div>
      <MiddleTruncate
        text={worktreePlaceOf(workspace.path, worktree.path)}
        className="pl-6 text-mono-sm text-tertiary"
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6">
        {worktree.ahead === null || worktree.behind === null ? null : (
          <span className="inline-flex items-center gap-1.5">
            <Distance ahead={worktree.ahead} behind={worktree.behind} />
            {workspace.defaultBranch === null ? null : (
              <span className="text-caption text-tertiary">
                {t("versus", { branch: workspace.defaultBranch })}
              </span>
            )}
          </span>
        )}
        {worktree.dirty === null || worktree.prunable ? null : (
          <span
            className={
              worktree.dirty === 0 ? "text-small text-tertiary" : "text-small text-waiting"
            }
          >
            {worktree.dirty === 0 ? t("clean") : t("dirtyCount", { count: worktree.dirty })}
          </span>
        )}
        {marks.map((mark) => (
          <MarkChip key={mark} mark={mark} worktree={worktree} />
        ))}
        {worktree.prunable ? null : (
          <WorktreeClash workspace={workspace.id} folder={worktree.path} />
        )}
        <span className="text-caption text-tertiary">
          {worktree.owned ? t("owned") : t("notOwned")}
        </span>
      </div>
      {worktree.prepared === null ? null : (
        <div className="pl-6">
          <PreparedLine worktree={worktree} name={branch ?? t("detached")} />
        </div>
      )}
    </li>
  )
}

/**
 * The Worktrees panel of a workspace page: each worktree of the repository, its marks, and its
 * deletion; "Clean up" forgets those whose folder is gone. A worktree is made by a launch.
 */
export const WorktreesPanel = ({ workspace }: { readonly workspace: Workspace }) => {
  const t = useT(WorkspacesWebMessages)
  const git = useAtomValue(workspaceGitAtom(workspace.id))
  const sessions = loadableOf(useAtomValue(sessionsAtom))
  const prune = useAtomSet(pruneWorktreesAtom, { mode: "promiseExit" })
  const [pruning, setPruning] = useState(false)
  const [removing, setRemoving] = useState<RemovalTarget | null>(null)
  const loadable = loadableOf(git)
  const count = loadable._tag === "Ready" ? loadable.value.worktrees.length : undefined
  const prunable = loadable._tag === "Ready" ? prunableCountOf(loadable.value.worktrees) : 0
  const cleanUp = async () => {
    setPruning(true)
    const exit = await prune({ payload: { workspace: workspace.id } })
    setPruning(false)
    const failure = failureOf(exit)
    if (failure !== null) {
      toast({ tone: "danger", title: <TextView text={failure} /> })
    } else if (exit._tag === "Success") {
      toast({ tone: "success", title: t("pruned", { count: exit.value }) })
    }
  }
  return (
    <Section
      title={t("worktreesTitle")}
      count={count}
      actions={
        // With no worktree yet, there is nothing to clean up.
        count === undefined || count === 0 ? undefined : (
          <Button
            size="sm"
            variant="ghost"
            icon={BrushCleaning}
            pending={pruning}
            aria-label={prunable === 0 ? undefined : t("pruneHint")}
            disabledReason={prunable === 0 ? t("pruneNothing") : undefined}
            onClick={() => void cleanUp()}
          >
            {t("pruneWorktrees")}
          </Button>
        )
      }
    >
      <RadarLine workspace={workspace} />
      <AsyncContent
        state={loadable}
        skeleton={<SkeletonRow />}
        errorTitle={t("gitFailed")}
        isEmpty={(value) => value.worktrees.length === 0}
        empty={<EmptyState icon={GitFork} size="inline" title={t("noWorktree")} />}
      >
        {(value) => (
          <Card padding="none" className="overflow-hidden">
            <ul aria-label={t("worktreesList")} className="flex flex-col divide-y divide-subtle">
              {value.worktrees.map((worktree) => (
                <WorktreeRow
                  key={worktree.path}
                  workspace={workspace}
                  worktree={worktree}
                  sessions={sessions._tag === "Ready" ? sessions.value : []}
                  onRemove={setRemoving}
                />
              ))}
            </ul>
          </Card>
        )}
      </AsyncContent>
      <RemoveWorktreeDialog
        workspace={workspace.id}
        worktree={removing}
        forcible
        onOpenChange={(open) => {
          if (!open) setRemoving(null)
        }}
      />
    </Section>
  )
}
