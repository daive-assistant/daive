import type { WorkspaceGit } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { AsyncContent, Card, Disclosure, IconButton, Section, SkeletonText } from "@daive/sdk/ui"
import { loadableOf } from "@daive/sdk/web"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { ArrowDown, ArrowUp, CircleCheck, GitBranch, RefreshCw } from "lucide-react"
import { workspaceGitAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { STATUS_FILES_SHOWN } from "../model/workspacesModel.ts"
import { GitFiles } from "./GitFiles.tsx"

/** Ahead and behind, arrows with their words for screen readers. */
export const Distance = ({
  ahead,
  behind,
}: {
  readonly ahead: number
  readonly behind: number
}) => {
  const t = useT(WorkspacesWebMessages)
  return (
    <span
      role="img"
      aria-label={t("aheadBehind", { ahead, behind })}
      title={t("aheadBehind", { ahead, behind })}
      className="inline-flex items-center gap-1.5 text-mono-sm text-secondary tabular-nums"
    >
      <span className="inline-flex items-center">
        <ArrowUp aria-hidden className="size-3" />
        {ahead}
      </span>
      <span className="inline-flex items-center">
        <ArrowDown aria-hidden className="size-3" />
        {behind}
      </span>
    </span>
  )
}

const MainCheckout = ({ git }: { readonly git: WorkspaceGit }) => {
  const t = useT(WorkspacesWebMessages)
  const status = git.status
  if (status === null) {
    return git.failure === null ? null : (
      <p className="text-small text-danger">
        <TextView text={git.failure} />
      </p>
    )
  }
  const count = status.files.length
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-primary">
          <GitBranch aria-hidden className="size-4 shrink-0 text-secondary" />
          <span className="truncate font-mono text-mono">{status.branch ?? t("detached")}</span>
        </span>
        {status.upstream === null ? (
          <span className="text-small text-tertiary">{t("noUpstream")}</span>
        ) : (
          <span className="inline-flex items-center gap-2">
            <Distance ahead={status.ahead} behind={status.behind} />
            <span className="truncate text-mono-sm text-tertiary">{status.upstream}</span>
          </span>
        )}
      </div>
      {count === 0 ? (
        <p className="inline-flex items-center gap-1.5 text-small text-success">
          <CircleCheck aria-hidden className="size-4" />
          {t("cleanTree")}
        </p>
      ) : (
        <Disclosure title={t("changedFiles", { count })} defaultOpen={count <= 8}>
          <div className="flex flex-col gap-2">
            <GitFiles
              files={status.files.slice(0, STATUS_FILES_SHOWN)}
              label={t("changedFiles", { count })}
            />
            {status.truncated || count > STATUS_FILES_SHOWN ? (
              <p className="text-caption text-tertiary">
                {t("filesTruncated", { count: Math.min(count, STATUS_FILES_SHOWN) })}
              </p>
            ) : null}
          </div>
        </Disclosure>
      )}
      {git.failure === null ? null : (
        <p className="text-small text-danger">
          <TextView text={git.failure} />
        </p>
      )}
    </div>
  )
}

/** The Git panel of a workspace page: its own folder's branch, upstream and changes. */
export const GitPanel = ({ workspace }: { readonly workspace: string }) => {
  const t = useT(WorkspacesWebMessages)
  const atom = workspaceGitAtom(workspace)
  const git = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  return (
    <Section
      title={t("gitTitle")}
      actions={<IconButton icon={RefreshCw} label={t("gitRefresh")} size="sm" onClick={refresh} />}
    >
      <Card>
        <AsyncContent
          state={loadableOf(git)}
          skeleton={<SkeletonText lines={3} />}
          errorTitle={t("gitFailed")}
        >
          {(value) => <MainCheckout git={value} />}
        </AsyncContent>
      </Card>
    </Section>
  )
}
