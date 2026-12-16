import {
  type PastSession,
  pageField,
  type Session,
  sessionStatusLookOf,
  type Text,
  type Workspace,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Banner,
  Button,
  Chip,
  EmptyState,
  FilterButton,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  RelativeTime,
  Row,
  SearchField,
  SectionHeader,
} from "@daive/sdk/ui"
import {
  currentQuery,
  failureTextOf,
  hrefOf,
  loadableOf,
  navigate,
  usePageContext,
  useQuery,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  CircleCheck,
  FolderGit2,
  GitBranch,
  History,
  LoaderCircle,
  type LucideIcon,
  MessagesSquare,
  Play,
  Plus,
  ShieldQuestionMark,
  SquareTerminal,
  Workflow,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { workspacesAtom } from "../../workspaces/index.ts"
import { NewSessionDialog } from "../components/NewSessionDialog.tsx"
import { AWAITED_ICONS, AwaitedWords, StatusIcon } from "../components/SessionStatus.tsx"
import { listPastSessionsAtom, resumeSessionAtom, sessionsAtom } from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import {
  groupedByWorkspace,
  isListTab,
  LIST_TABS,
  type ListTab,
  listed,
  type RowDetail,
  rowDetailOf,
  type SessionGroup,
  STATUS,
  tabCounts,
} from "../model/sessionsModel.ts"

const FILTERS = {
  all: { label: "tabAll", icon: undefined },
  waiting: { label: "tabWaiting", icon: ShieldQuestionMark },
  working: { label: "tabWorking", icon: LoaderCircle },
  done: { label: "tabDone", icon: CircleCheck },
} as const satisfies Readonly<
  Record<ListTab, { readonly label: string; readonly icon: LucideIcon | undefined }>
>

const FailureBanner = ({ error }: { readonly error: Text | null }) =>
  error === null ? null : (
    <Banner tone="danger">
      <TextView text={error} />
    </Banner>
  )

/** The line of a row that says what the session does now, when it matters. */
const Detail = ({ detail }: { readonly detail: RowDetail }) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  switch (detail.kind) {
    case "waiting":
      return <AwaitedWords awaited={detail.awaited} />
    case "parked":
      return (
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 text-waiting">
            {t("rowParked", { time: f.time(detail.since) })} ·
          </span>
          <AwaitedWords awaited={detail.awaited} />
        </span>
      )
    case "working":
      return <span className="text-working">{t("rowWorking")}</span>
    case "failed":
      return <span className="text-danger">{t("rowFailed")}</span>
    case "interrupted":
      return <span className="text-warning">{t("rowInterrupted")}</span>
    case "stopped":
      return <span className="text-warning">{t("rowStopped", { time: f.time(detail.at) })}</span>
  }
}

/**
 * A session of the list: one line (its status icon, its title, what it cost and when),
 * and a second only when it has something to say: what it waits on or does now, its worktree's
 * branch, the action that opened it. The status is said once: by the icon, and in words by that
 * line, or on the right for a session that never had a message.
 */
const SessionRow = ({ session }: { readonly session: Session }) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const look = sessionStatusLookOf(session)
  const detail = rowDetailOf(session)
  const awaited =
    detail?.kind === "waiting" || detail?.kind === "parked" ? detail.awaited : undefined
  const meta = [
    detail === null ? null : <Detail key="detail" detail={detail} />,
    session.worktree === null ? null : (
      <span
        key="branch"
        className="inline-flex min-w-0 items-center gap-1 font-mono text-mono-sm text-secondary"
      >
        <GitBranch aria-hidden className="size-3 shrink-0 text-tertiary" />
        <span className="truncate">{session.worktree.branch}</span>
      </span>
    ),
    // A session I opened myself comes from a run too: only an action's origin is told.
    session.origin === null ? null : (
      <span key="origin" className="inline-flex min-w-0 items-center gap-1">
        <Workflow aria-hidden className="size-3.5 shrink-0 text-tertiary" />
        <span className="truncate">{session.origin.label ?? t("originRun")}</span>
      </span>
    ),
  ].filter((part) => part !== null)
  return (
    <Row
      href={hrefOf(`/sessions/${session.id}`)}
      leading={
        <StatusIcon
          look={look}
          icon={
            awaited === undefined || look === "parked" ? undefined : AWAITED_ICONS[awaited.kind]
          }
        />
      }
      title={session.title}
      meta={meta.length === 0 ? undefined : meta}
      trailing={
        <span className="flex items-center gap-1.5 text-small text-tertiary">
          {look === "new" ? (
            <span className="text-secondary">{t("statusNew")}</span>
          ) : (
            <span className="sr-only">
              {look === "parked" ? t("statusWaiting") : t(STATUS[look].label)}
            </span>
          )}
          {look === "new" ? (
            <span aria-hidden className="text-disabled">
              ·
            </span>
          ) : null}
          {session.costUsd > 0 ? (
            <>
              <span className="tabular-nums">{f.usd(session.costUsd)}</span>
              <span aria-hidden className="text-disabled">
                ·
              </span>
            </>
          ) : null}
          <RelativeTime at={session.updatedAt} />
        </span>
      }
    />
  )
}

/** A workspace's sessions under its header (folder icon, name, count, path). */
const Group = ({
  group,
  workspace,
}: {
  readonly group: SessionGroup
  readonly workspace: Workspace | null
}) => {
  const t = useT(SessionsWebMessages)
  const label = workspace?.name ?? group.workspace ?? t("outsideWorkspaces")
  return (
    <section className="flex flex-col gap-3" aria-label={label}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <SectionHeader
          title={
            <span className="flex items-center gap-2">
              <FolderGit2 aria-hidden className="size-4 shrink-0 text-tertiary" />
              {group.workspace === null ? (
                label
              ) : (
                <a
                  href={hrefOf(`/workspaces/${encodeURIComponent(group.workspace)}`)}
                  className="rounded-sm hover:text-accent focus-visible:outline-2 focus-visible:outline-focus"
                >
                  {label}
                </a>
              )}
            </span>
          }
          count={group.sessions.length}
        />
        {workspace === null ? null : (
          <span className="min-w-0 truncate font-mono text-mono-sm text-tertiary">
            {workspace.path}
          </span>
        )}
      </div>
      <List
        aria-label={label}
        variant="card"
        items={group.sessions}
        getKey={(session) => session.id}
        renderRow={(session) => <SessionRow session={session} />}
      />
    </section>
  )
}

/** The sessions Claude Code keeps on this machine, to go on with one in Daive. */
const PastSessions = ({ held }: { readonly held: ReadonlySet<string> }) => {
  const t = useT(SessionsWebMessages)
  const list = useAtomSet(listPastSessionsAtom, { mode: "promiseExit" })
  const resume = useAtomSet(resumeSessionAtom, { mode: "promiseExit" })
  const [past, setPast] = useState<ReadonlyArray<PastSession> | null>(null)
  const [error, setError] = useState<Text | null>(null)
  const [loading, setLoading] = useState(false)
  const [resuming, setResuming] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    const exit = await list({ payload: { limit: 30 } })
    setLoading(false)
    setError(failureTextOf(exit))
    if (Exit.isSuccess(exit)) setPast(exit.value)
  }
  const open = async (id: string) => {
    setResuming(id)
    const exit = await resume({ payload: { id } })
    setResuming(null)
    setError(failureTextOf(exit))
    if (Exit.isSuccess(exit)) navigate(`/sessions/${exit.value.id}`)
  }
  // Those Daive holds already are in the list above.
  const shown = past?.filter((session) => !held.has(session.id)) ?? null

  return (
    <section className="flex flex-col gap-3" aria-label={t("pastTitle")}>
      <SectionHeader
        title={t("pastTitle")}
        description={t("pastDescription")}
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={History}
            pending={loading}
            onClick={() => void load()}
          >
            {past === null ? t("pastShow") : t("pastRefresh")}
          </Button>
        }
      />
      <FailureBanner error={error} />
      {shown === null ? null : shown.length === 0 ? (
        <p className="text-small text-secondary">
          {past?.length === 0 ? t("pastEmpty") : t("pastAllHeld")}
        </p>
      ) : (
        <List
          aria-label={t("pastTitle")}
          variant="card"
          items={shown}
          getKey={(session) => session.id}
          renderRow={(session) => (
            <Row
              leading={<SquareTerminal aria-hidden className="size-4 text-waiting-dot" />}
              title={session.name ?? session.title}
              titleHint={session.title}
              meta={[
                <span key="cwd" className="font-mono text-mono-sm">
                  {session.cwd === null
                    ? t("unknownFolder")
                    : (session.cwd.split("/").filter(Boolean).at(-1) ?? session.cwd)}
                </span>,
                session.gitBranch === null ? null : (
                  <span
                    key="branch"
                    className="inline-flex items-center gap-1 font-mono text-mono-sm"
                  >
                    <GitBranch aria-hidden className="size-3 shrink-0" />
                    {session.gitBranch}
                  </span>
                ),
              ]}
              trailing={
                <RelativeTime at={session.lastModified} className="text-small text-tertiary" />
              }
              actions={
                <Button
                  size="sm"
                  variant="secondary"
                  icon={Play}
                  pending={resuming === session.id}
                  onClick={() => void open(session.id)}
                >
                  {t("resume")}
                </Button>
              }
            />
          )}
        />
      )}
    </section>
  )
}

/**
 * `#/sessions`: the sessions Daive holds, grouped by workspace, filtered by what
 * they do now and searched; the past ones of Claude Code; a new one.
 */
const SessionsPage = () => {
  usePageContext({ owner: "core", kind: "page", fields: { page: pageField.technical("sessions") } })
  const t = useT(SessionsWebMessages)
  const sessions = useAtomValue(sessionsAtom)
  const workspaces = useAtomValue(workspacesAtom)
  const query = useQuery()
  const state = query.get("state")
  const tab: ListTab = isListTab(state) ? state : "all"
  const workspace = query.get("workspace")
  const [search, setSearch] = useState("")
  // The "New session" dialog, on the workspace the list is filtered on.
  const [creating, setCreating] = useState(false)
  const create = () => setCreating(true)
  // `?new=1` (the palette's "New session", the `c` shortcut) opens it, once.
  const asked = query.get("new") === "1"
  useEffect(() => {
    if (!asked) return
    setCreating(true)
    const params = currentQuery()
    params.delete("new")
    const rest = params.toString()
    navigate(rest === "" ? "/sessions" : `/sessions?${rest}`, { replace: true })
  }, [asked])
  useShortcut(
    {
      id: "sessions.new",
      keys: ["n"],
      scope: "list",
      group: SessionsWebMessages.text("title"),
      label: SessionsWebMessages.text("newSession"),
      run: create,
    },
    [workspace],
  )

  const known = AsyncResult.isSuccess(workspaces) ? workspaces.value : []
  const byId = useMemo(() => new Map(known.map((one) => [one.id, one])), [known])
  const names = useMemo(() => new Map(known.map((one) => [one.id, one.name])), [known])
  const all = AsyncResult.isSuccess(sessions) ? sessions.value : []
  const held = useMemo(() => new Set(all.map((one) => one.id)), [all])
  const counts = tabCounts(all, workspace)
  const filter = { tab, search, workspace, names }
  const setQuery = (next: {
    readonly state?: string | null
    readonly workspace?: string | null
  }) => {
    const params = new URLSearchParams()
    const nextState = next.state === undefined ? tab : next.state
    const nextWorkspace = next.workspace === undefined ? workspace : next.workspace
    if (nextState !== null && nextState !== "all") params.set("state", nextState)
    if (nextWorkspace !== null) params.set("workspace", nextWorkspace)
    const rest = params.toString()
    navigate(rest === "" ? "/sessions" : `/sessions?${rest}`, { replace: true })
  }

  return (
    <Page
      header={
        <PageHeader
          title={t("title")}
          documentTitle={t("title")}
          description={t("description")}
          // With no session yet, the empty state holds the one "New session".
          actions={
            AsyncResult.isSuccess(sessions) && all.length === 0 ? undefined : (
              <Button variant="primary" icon={Plus} shortcut="N" onClick={create}>
                {t("newSession")}
              </Button>
            )
          }
          toolbar={
            all.length === 0 ? undefined : (
              // The toolbar of every list (runs, agents): the search first, then the filters.
              <div className="flex w-full flex-wrap items-center gap-2">
                <SearchField
                  size="md"
                  pageSearch
                  value={search}
                  onChange={setSearch}
                  placeholder={t("search")}
                  aria-label={t("search")}
                  className="min-w-48 sm:max-w-72"
                />
                {LIST_TABS.filter((value) => value === "all" || counts[value] > 0).map((value) => (
                  <FilterButton
                    key={value}
                    label={t(FILTERS[value].label)}
                    icon={FILTERS[value].icon}
                    count={counts[value]}
                    active={tab === value}
                    onClick={() => setQuery({ state: value })}
                  />
                ))}
                {workspace === null ? null : (
                  <Chip
                    icon={FolderGit2}
                    onRemove={() => setQuery({ workspace: null })}
                    removeLabel={t("workspaceChipRemove")}
                  >
                    {t("workspaceChip", { name: names.get(workspace) ?? workspace })}
                  </Chip>
                )}
              </div>
            )
          }
        />
      }
    >
      <div className={`flex flex-col ${all.length === 0 ? "gap-2" : "gap-10"}`}>
        <AsyncContent
          state={loadableOf(sessions)}
          skeleton={<ListSkeleton rows={5} />}
          errorTitle={t("readFailed")}
          isEmpty={(list) => list.length === 0}
          empty={
            known.length === 0 && AsyncResult.isSuccess(workspaces) ? (
              <EmptyState
                icon={FolderGit2}
                size="hero"
                title={t("emptyTitle")}
                description={t("emptyNoWorkspace")}
                primary={
                  <Button variant="primary" icon={Plus} href={hrefOf("/workspaces?add=1")}>
                    {t("addWorkspace")}
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={MessagesSquare}
                size="hero"
                title={t("emptyTitle")}
                description={t("emptyDescription")}
                primary={
                  <Button variant="primary" icon={Plus} onClick={create}>
                    {t("newSession")}
                  </Button>
                }
              />
            )
          }
        >
          {(list) => {
            const shown = listed(list, filter)
            return shown.length === 0 ? (
              <EmptyState
                icon={MessagesSquare}
                size="section"
                title={t("emptyFilter")}
                primary={
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSearch("")
                      setQuery({ state: "all", workspace: null })
                    }}
                  >
                    {t("clearFilters")}
                  </Button>
                }
              />
            ) : (
              <div className="flex flex-col gap-8">
                {groupedByWorkspace(shown).map((group) => (
                  <Group
                    key={group.workspace ?? ""}
                    group={group}
                    workspace={
                      group.workspace === null ? null : (byId.get(group.workspace) ?? null)
                    }
                  />
                ))}
              </div>
            )
          }}
        </AsyncContent>
        <PastSessions held={held} />
      </div>
      <NewSessionDialog open={creating} onOpenChange={setCreating} workspace={workspace} />
    </Page>
  )
}

export default SessionsPage
