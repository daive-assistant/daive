import { pageField, type Workspace } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Card,
  Chip,
  CopyButton,
  MiddleTruncate,
  Page,
  PageHeader,
  PageNotFound,
  SkeletonHeader,
  SkeletonRow,
  SkeletonText,
} from "@daive/sdk/ui"
import { hrefOf, navigate, type PageProps, usePageContext } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { GitBranch } from "lucide-react"
import { useState } from "react"
import { RelatedSections } from "../../runs/index.ts"
import { GitPanel } from "../components/GitPanel.tsx"
import { NewSessionButton } from "../components/NewSessionButton.tsx"
import { RemoveWorkspaceDialog } from "../components/RemoveWorkspaceDialog.tsx"
import { WorkspaceIcon } from "../components/WorkspaceIcon.tsx"
import { WorkspaceMenu } from "../components/WorkspaceMenu.tsx"
import { WorkspaceSessions } from "../components/WorkspaceSessions.tsx"
import { WorktreesPanel } from "../components/WorktreesPanel.tsx"
import { workspacesAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { inWorkspace, remoteLabelOf } from "../model/workspacesModel.ts"

/** Its folder, under the name. */
const PathLine = ({ workspace }: { readonly workspace: Workspace }) => {
  const t = useT(WorkspacesWebMessages)
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-secondary">
      <MiddleTruncate
        text={workspace.path}
        keepEnd={32}
        className="min-w-0 font-mono text-mono-sm"
      />
      <CopyButton value={workspace.path} size="sm" label={t("copyPath")} />
    </span>
  )
}

/** Its default branch and its remote, beside the name. */
const Facts = ({ workspace }: { readonly workspace: Workspace }) => {
  const remote = remoteLabelOf(workspace.remote)
  return (
    <>
      {workspace.defaultBranch === null ? null : (
        <Chip icon={GitBranch} mono>
          {workspace.defaultBranch}
        </Chip>
      )}
      {remote === null ? null : <Chip>{remote}</Chip>}
    </>
  )
}

const Loading = () => (
  <Page header={<SkeletonHeader />} aside={<SkeletonText lines={4} />}>
    <SkeletonRow />
    <SkeletonRow />
  </Page>
)

/** `#/workspaces/:id`: its sessions, its git and its worktrees. */
const WorkspacePage = ({ params }: PageProps) => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("workspace"),
      workspace: pageField.technical(params.id ?? null),
    },
  })
  const t = useT(WorkspacesWebMessages)
  const id = params.id ?? ""
  const workspaces = useAtomValue(workspacesAtom)
  const [removing, setRemoving] = useState(false)
  if (AsyncResult.isInitial(workspaces)) return <Loading />
  const workspace = AsyncResult.isSuccess(workspaces)
    ? workspaces.value.find((one) => one.id === id)
    : undefined
  if (workspace === undefined) {
    return (
      <PageNotFound
        title={t("notFoundTitle")}
        description={t("notFoundMessage")}
        breadcrumb={[{ label: t("title"), href: hrefOf("/workspaces") }]}
        back={{ label: t("seeAll"), href: hrefOf("/workspaces") }}
      />
    )
  }
  const aside = !workspace.available ? undefined : workspace.kind === "git" ? (
    <>
      <GitPanel workspace={workspace.id} />
      <WorktreesPanel workspace={workspace} />
    </>
  ) : (
    <Card>
      <p className="text-small text-secondary">{t("notGitCard")}</p>
    </Card>
  )
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          leading={<WorkspaceIcon workspace={workspace} size={36} />}
          title={workspace.name}
          documentTitle={workspace.name}
          breadcrumb={[{ label: t("title"), href: hrefOf("/workspaces") }]}
          chips={<Facts workspace={workspace} />}
          description={<PathLine workspace={workspace} />}
          actions={
            <>
              <NewSessionButton workspace={workspace} />
              <WorkspaceMenu workspace={workspace} size="md" onRemove={() => setRemoving(true)} />
            </>
          }
        />
      }
      aside={aside}
      asideFirst
    >
      {workspace.available ? null : (
        <Banner
          tone="waiting"
          actions={
            <Button size="sm" onClick={() => setRemoving(true)}>
              {t("remove")}
            </Button>
          }
        >
          {t("unavailableBanner", { path: workspace.path })}
        </Banner>
      )}
      <WorkspaceSessions
        title={t("sessionsTitle")}
        where={inWorkspace(workspace.id)}
        base={workspace.path}
        // "New session" is in the header: not twice.
        empty={t("noSessionIn", { name: workspace.name })}
      />
      <RelatedSections workspace={workspace.id} />
      <RemoveWorkspaceDialog
        workspace={removing ? workspace : null}
        onOpenChange={setRemoving}
        onRemoved={() => navigate("/workspaces")}
      />
    </Page>
  )
}

export default WorkspacePage
