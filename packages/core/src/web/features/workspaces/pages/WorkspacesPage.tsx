import { pageField, type Session, type Workspace } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Banner,
  Button,
  CopyButton,
  EmptyState,
  ListSkeleton,
  MiddleTruncate,
  Page,
  PageHeader,
} from "@daive/sdk/ui"
import { Link, loadableOf, navigate, usePageContext, useQuery } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ChevronRight, FolderGit2, FolderX, Plus } from "lucide-react"
import { useState } from "react"
import { sessionsAtom } from "../../sessions/index.ts"
import { AddWorkspaceDialog } from "../components/AddWorkspaceDialog.tsx"
import { NewSessionButton } from "../components/NewSessionButton.tsx"
import { RemoveWorkspaceDialog } from "../components/RemoveWorkspaceDialog.tsx"
import { RepositoryCard } from "../components/RepositoryCard.tsx"
import { SessionLine } from "../components/SessionLine.tsx"
import { WorkspaceIcon } from "../components/WorkspaceIcon.tsx"
import { WorkspaceMenu } from "../components/WorkspaceMenu.tsx"
import { workspacesAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { inWorkspace, latestSessionsOf, remoteLabelOf } from "../model/workspacesModel.ts"

/** The few sessions of a workspace, what waits for me first, and the way to all of them. */
const LatestSessions = ({
  workspace,
  sessions,
}: {
  readonly workspace: Workspace
  readonly sessions: ReadonlyArray<Session> | null
}) => {
  const t = useT(WorkspacesWebMessages)
  if (sessions === null) return <ListSkeleton rows={2} />
  const latest = latestSessionsOf(sessions, inWorkspace(workspace.id))
  if (latest.total === 0) {
    return (
      // "New session" is in the workspace's header, once.
      <div className="rounded-xl border border-dashed border-default px-4 py-3">
        <span className="text-small text-tertiary">
          {t("noSessionIn", { name: workspace.name })}
        </span>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <ul
        aria-label={t("sessionsOf", { name: workspace.name })}
        className="divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised shadow-xs"
      >
        {latest.shown.map((session) => (
          <SessionLine key={session.id} session={session} base={workspace.path} />
        ))}
      </ul>
      {latest.total <= latest.shown.length ? null : (
        <Link
          to={`/workspaces/${encodeURIComponent(workspace.id)}`}
          className="inline-flex items-center gap-1 self-start text-small font-medium text-link hover:underline"
        >
          {t("seeSessionsOf", { count: latest.total, name: workspace.name })}
          <ChevronRight aria-hidden className="size-3.5" />
        </Link>
      )}
    </div>
  )
}

/**
 * One workspace, as a section: its tile, name and folder, remote and default branch; "New
 * session"; its git in one line; its latest sessions.
 */
const WorkspaceSection = ({
  workspace,
  sessions,
  onRemove,
}: {
  readonly workspace: Workspace
  readonly sessions: ReadonlyArray<Session> | null
  readonly onRemove: () => void
}) => {
  const t = useT(WorkspacesWebMessages)
  const remote = remoteLabelOf(workspace.remote)
  return (
    <section aria-labelledby={`ws-${workspace.id}`} className="flex flex-col gap-3">
      <header className="group/head flex min-w-0 items-start gap-3">
        <WorkspaceIcon workspace={workspace} size={36} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Link
            id={`ws-${workspace.id}`}
            to={`/workspaces/${encodeURIComponent(workspace.id)}`}
            className="self-start truncate text-section font-semibold text-primary hover:text-accent focus-visible:underline focus-visible:outline-hidden"
          >
            {workspace.name}
          </Link>
          <span className="flex min-w-0 items-center gap-1.5 text-caption text-tertiary">
            <MiddleTruncate text={workspace.path} keepEnd={28} className="min-w-0 font-mono" />
            <span className="hidden group-focus-within/head:inline-flex group-hover/head:inline-flex">
              <CopyButton value={workspace.path} label={t("copyPath")} size="sm" />
            </span>
            {remote === null ? null : (
              <>
                <span aria-hidden>·</span>
                <span className="shrink-0 font-mono">{remote}</span>
              </>
            )}
            {workspace.kind === "git" ? null : (
              <>
                <span aria-hidden>·</span>
                <span className="shrink-0">{t("plainFolder")}</span>
              </>
            )}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* One family: bordered buttons of one height. */}
          <NewSessionButton workspace={workspace} variant="secondary" />
          <WorkspaceMenu workspace={workspace} size="md" onRemove={onRemove} />
        </div>
      </header>
      {!workspace.available ? (
        <Banner tone="waiting" icon={FolderX}>
          {t("unavailableBanner", { path: workspace.path })}
        </Banner>
      ) : workspace.kind === "git" ? (
        <RepositoryCard workspace={workspace} />
      ) : null}
      <LatestSessions workspace={workspace} sessions={sessions} />
    </section>
  )
}

/**
 * `#/workspaces`, a stacked page: every workspace with what git says of it now and its latest
 * sessions, what waits for me first. `?add=1` opens the Add workspace dialog (the sidebar's "+"
 * and the palette's "Add a workspace").
 */
const WorkspacesPage = () => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: { page: pageField.technical("workspaces") },
  })
  const t = useT(WorkspacesWebMessages)
  const query = useQuery()
  const workspaces = useAtomValue(workspacesAtom)
  const sessions = useAtomValue(sessionsAtom)
  const [removing, setRemoving] = useState<Workspace | null>(null)
  const adding = query.has("add")
  const setAdding = (open: boolean) =>
    navigate(open ? "/workspaces?add=1" : "/workspaces", { replace: true })
  const add = (
    <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>
      {t("add")}
    </Button>
  )
  return (
    <Page
      header={
        <PageHeader
          title={t("title")}
          documentTitle={t("title")}
          description={t("description")}
          // With none yet, the empty state's own button is the one way in.
          actions={
            AsyncResult.isSuccess(workspaces) && workspaces.value.length === 0 ? undefined : add
          }
        />
      }
    >
      <div className="flex flex-col gap-3">
        <AsyncContent
          state={loadableOf(workspaces)}
          skeleton={<ListSkeleton rows={3} />}
          errorTitle={t("readFailed")}
          isEmpty={(all) => all.length === 0}
          empty={
            <EmptyState
              icon={FolderGit2}
              size="hero"
              title={t("emptyTitle")}
              description={t("emptyDescription")}
              primary={add}
            />
          }
        >
          {(all) => (
            <div className="flex flex-col gap-10">
              {all.map((workspace) => (
                <WorkspaceSection
                  key={workspace.id}
                  workspace={workspace}
                  sessions={AsyncResult.isSuccess(sessions) ? sessions.value : null}
                  onRemove={() => setRemoving(workspace)}
                />
              ))}
            </div>
          )}
        </AsyncContent>
      </div>
      <AddWorkspaceDialog open={adding} onOpenChange={setAdding} />
      <RemoveWorkspaceDialog
        workspace={removing}
        onOpenChange={(open) => {
          if (!open) setRemoving(null)
        }}
      />
    </Page>
  )
}

export default WorkspacesPage
