import { pageField, type Workspace, type Worktree } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Card,
  Chip,
  CopyButton,
  DataList,
  IconButton,
  KindIcon,
  Menu,
  MiddleTruncate,
  Page,
  PageHeader,
  PageNotFound,
  Section,
  SkeletonHeader,
  SkeletonText,
} from "@daive/sdk/ui"
import { causeTextOf, hrefOf, navigate, type PageProps, usePageContext } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Copy, Ellipsis, GitBranch, GitFork, Lock, Trash } from "lucide-react"
import { useState } from "react"
import { CheckoutChanges } from "../components/CheckoutChanges.tsx"
import { Distance } from "../components/GitPanel.tsx"
import { PreparedLine } from "../components/PreparedLine.tsx"
import { RemoveWorktreeDialog } from "../components/RemoveWorktreeDialog.tsx"
import { WorkspaceSessions } from "../components/WorkspaceSessions.tsx"
import { workspaceGitAtom, workspacesAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { branchOfRoute, inFolder, removalBlockOf, worktreeOn } from "../model/workspacesModel.ts"

const Loading = () => (
  <Page header={<SkeletonHeader />}>
    <SkeletonText lines={4} />
  </Page>
)

/** The worktree, or its workspace, is not there: the one not-found page, and one way back. */
const NotFound = ({
  title,
  message,
  back,
}: {
  readonly title: string
  readonly message: string
  readonly back: { readonly label: string; readonly to: string }
}) => {
  const t = useT(WorkspacesWebMessages)
  return (
    <PageNotFound
      title={title}
      description={message}
      breadcrumb={[{ label: t("title"), href: hrefOf("/workspaces") }]}
      back={{ label: back.label, href: hrefOf(back.to) }}
    />
  )
}

const State = ({
  workspace,
  worktree,
}: {
  readonly workspace: Workspace
  readonly worktree: Worktree
}) => {
  const t = useT(WorkspacesWebMessages)
  return (
    <Section title={t("statusTitle")}>
      <Card>
        <DataList
          items={[
            {
              key: t("folderLabel"),
              value: (
                <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                  <MiddleTruncate text={worktree.path} className="min-w-0 font-mono text-mono" />
                  <CopyButton value={worktree.path} size="sm" label={t("copyPath")} />
                </span>
              ),
            },
            ...(workspace.defaultBranch === null ||
            worktree.ahead === null ||
            worktree.behind === null
              ? []
              : [
                  {
                    key: t("distanceLabel"),
                    value: (
                      <span className="inline-flex items-center gap-2 text-body">
                        <Distance ahead={worktree.ahead} behind={worktree.behind} />
                        <span className="text-body text-secondary">
                          {t("versus", { branch: workspace.defaultBranch })}
                        </span>
                      </span>
                    ),
                  },
                ]),
            ...(worktree.prepared === null
              ? []
              : [
                  {
                    key: t("preparedLabel"),
                    value: (
                      <PreparedLine worktree={worktree} name={worktree.branch ?? worktree.path} />
                    ),
                  },
                ]),
            {
              key: t("changesLabel"),
              value: worktree.prunable ? (
                t("gone")
              ) : worktree.dirty === null ? (
                <span className="text-danger">{t("unreadableHint")}</span>
              ) : worktree.dirty === 0 ? (
                t("cleanTree")
              ) : (
                <span className="text-waiting">{t("changedFiles", { count: worktree.dirty })}</span>
              ),
            },
          ]}
        />
      </Card>
    </Section>
  )
}

/**
 * `#/workspaces/:id/worktrees/*`, `*` being the branch: where it is, how far from the default
 * branch, its changes and its sessions.
 */
const WorktreePage = ({ params }: PageProps) => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("worktree"),
      workspace: pageField.technical(params.id ?? null),
      worktree: pageField.reference(params["*"] ?? null),
    },
  })
  const t = useT(WorkspacesWebMessages)
  const text = useText()
  const id = params.id ?? ""
  const branch = branchOfRoute(params["*"] ?? "")
  const workspaces = useAtomValue(workspacesAtom)
  const git = useAtomValue(workspaceGitAtom(id))
  const [removing, setRemoving] = useState(false)
  if (AsyncResult.isInitial(workspaces)) return <Loading />
  const workspace = AsyncResult.isSuccess(workspaces)
    ? workspaces.value.find((one) => one.id === id)
    : undefined
  if (workspace === undefined) {
    return (
      <NotFound
        title={t("notFoundTitle")}
        message={t("notFoundMessage")}
        back={{ label: t("seeAll"), to: "/workspaces" }}
      />
    )
  }
  const workspaceRoute = `/workspaces/${encodeURIComponent(workspace.id)}`
  if (AsyncResult.isInitial(git)) return <Loading />
  if (AsyncResult.isFailure(git) && git.previousSuccess._tag === "None") {
    return (
      <NotFound
        title={t("gitFailed")}
        message={text(causeTextOf(git.cause))}
        back={{ label: t("backToWorkspace", { name: workspace.name }), to: workspaceRoute }}
      />
    )
  }
  const worktrees = AsyncResult.isSuccess(git)
    ? git.value.worktrees
    : AsyncResult.isFailure(git) && git.previousSuccess._tag === "Some"
      ? git.previousSuccess.value.value.worktrees
      : []
  const worktree = worktreeOn(worktrees, branch)
  if (worktree === undefined) {
    return (
      <NotFound
        title={t("worktreeNotFound")}
        message={t("worktreeNotFoundMessage", { name: workspace.name, branch })}
        back={{ label: t("backToWorkspace", { name: workspace.name }), to: workspaceRoute }}
      />
    )
  }
  const block = removalBlockOf(worktree)
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          leading={<KindIcon icon={GitFork} tint="violet" size={36} label={t("worktreeChip")} />}
          title={branch}
          documentTitle={`${branch} · ${workspace.name}`}
          breadcrumb={[
            { label: t("title"), href: hrefOf("/workspaces") },
            { label: workspace.name, href: hrefOf(workspaceRoute) },
          ]}
          chips={
            <>
              <Chip icon={GitBranch} mono>
                {branch}
              </Chip>
              <Chip href={hrefOf(workspaceRoute)}>{workspace.name}</Chip>
              <Chip>{worktree.owned ? t("owned") : t("notOwned")}</Chip>
              {worktree.locked === null ? null : (
                <Chip tone="waiting" icon={Lock}>
                  {t("locked")}
                </Chip>
              )}
            </>
          }
          actions={
            <Menu
              align="end"
              aria-label={t("worktreeActions", { branch })}
              trigger={
                <IconButton
                  icon={Ellipsis}
                  variant="secondary"
                  label={t("worktreeActions", { branch })}
                />
              }
              items={[
                {
                  key: "copy",
                  label: t("copyPath"),
                  icon: Copy,
                  onSelect: () => void navigator.clipboard?.writeText(worktree.path),
                },
                { type: "separator", key: "danger" },
                {
                  key: "remove",
                  label: t("removeWorktree"),
                  icon: Trash,
                  tone: "danger",
                  disabledReason:
                    block === "notOwned"
                      ? t("removeOnlyOwned")
                      : block === "locked"
                        ? t("removeLocked")
                        : undefined,
                  onSelect: () => setRemoving(true),
                },
              ]}
            />
          }
        />
      }
    >
      {worktree.prunable ? <Banner tone="danger">{t("goneBanner")}</Banner> : null}
      {worktree.locked === null ? null : (
        <Banner tone="waiting" icon={Lock}>
          {worktree.locked === ""
            ? t("lockedBannerNoReason")
            : t("lockedBanner", { reason: worktree.locked })}
        </Banner>
      )}
      <State workspace={workspace} worktree={worktree} />
      {worktree.prunable ? null : <CheckoutChanges workspace={workspace.id} branch={branch} />}
      <WorkspaceSessions
        title={t("sessionsHere")}
        where={inFolder(worktree.path)}
        base={worktree.path}
        empty={t("noSessionHere")}
      />
      <RemoveWorktreeDialog
        workspace={workspace.id}
        worktree={removing ? { path: worktree.path, branch, answering: worktree.answering } : null}
        onOpenChange={setRemoving}
        onRemoved={() => navigate(workspaceRoute)}
      />
    </Page>
  )
}

export default WorktreePage
