import {
  type DataSourceStatus,
  draftOfNamed,
  type FilterDraft,
  type FilterGroup,
  isTextKey,
  limitedTextOf,
  newFilterDraft,
  pageField,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  EmptyState,
  ErrorState,
  FilterMenu,
  GroupLabel,
  IconButton,
  KeyCombo,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  SyncStatus,
  TargetListFrameView,
  useNow,
} from "@daive/sdk/ui"
import {
  hrefOf,
  oneOfParam,
  type PageProps,
  paramsOf,
  type QueryCodec,
  type QueryMemory,
  searchOf,
  usePageContext,
  useRouteQuery,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUp, ArrowUpDown, Eye, Group, Pencil, Play, Plus, Settings } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useState } from "react"
import { LinearMessages } from "../../messages.ts"
import {
  DEFAULT_VIEW,
  filterOf,
  ISSUE_FILTER,
  type Issue,
  type IssueItem,
  type IssueView,
  isOpen,
  issueRoute,
  LIST_VIEWS,
  type LinearState,
  linearViewsOf,
  PLUGIN_ID,
  type StepId,
  SYNCED_KEY,
} from "../../shared/index.ts"
import { useTellSession } from "../components/DriftNote.tsx"
import { CommentDialog, NewIssueDialog } from "../components/IssueDialogs.tsx"
import { IssueRow } from "../components/IssueRow.tsx"
import { STATE_LOOKS, STEP_LOOKS } from "../components/looks.tsx"
import { useStartMany } from "../components/StartToast.tsx"
import { UpdateLinearDialog } from "../components/UpdateLinearDialog.tsx"
import { tellRefused, useIssueWrites } from "../components/useIssueWrites.tsx"
import { type PickerKind, ValuePicker } from "../components/ValuePicker.tsx"
import { ViewEditor } from "../components/ViewEditor.tsx"
import {
  behindAtom,
  issuesAtom,
  issuesKeyOf,
  linearAtom,
  refreshAtom,
  removeViewAtom,
  syncAtom,
} from "../data/linear.ts"
import { changeOf } from "../model/changes.ts"
import {
  DEFAULT_GROUP,
  DEFAULT_SORT,
  GROUP_BYS,
  type GroupLook,
  groupLookOf,
  groupOf,
  type ListQuery,
  orderedItems,
  type Pinned,
  ROWS_AT_ONCE,
  SORT_BYS,
  shownOf,
} from "../model/groups.ts"
import { IssuePanel } from "./IssuePage.tsx"

/** The list's own route in the app. */
const LIST_ROUTE = `/p/${PLUGIN_ID}`

/** Where the plugin's settings are: the key, the teams, the pace. */
const SETTINGS_HREF = hrefOf(`/settings/plugins/${PLUGIN_ID}`)

/** How long the filter waits after the last key before the list follows it. */
const FILTER_DELAY_MS = 250

type Ready = Extract<LinearState, { _tag: "Ready" }>

/** The page's address: its list, and `new=issue` while a new issue is being written. */
interface PageQuery extends ListQuery {
  readonly compose: boolean
}

/** The page's address: `?view=thisCycle&filter=…&group=project&sort=updated`, defaults left out. */
const CODEC: QueryCodec<PageQuery> = {
  decode: (params) => ({
    view: params.get("view") ?? DEFAULT_VIEW,
    filter: params.get("filter") ?? "",
    group: oneOfParam(params, "group", GROUP_BYS) ?? DEFAULT_GROUP,
    sort: oneOfParam(params, "sort", SORT_BYS) ?? DEFAULT_SORT,
    compose: params.get("new") === "issue",
  }),
  encode: (query) =>
    searchOf(
      paramsOf({
        view: query.view === DEFAULT_VIEW ? null : query.view,
        filter: query.filter,
        group: query.group === DEFAULT_GROUP ? null : query.group,
        sort: query.sort === DEFAULT_SORT ? null : query.sort,
        new: query.compose ? "issue" : null,
      }),
    ),
}

/** The grouping and the sort, remembered per view in this browser. */
const MEMORY: QueryMemory<PageQuery> = {
  keyOf: (query) => `daive.linear.issues.${query.view}`,
  kept: (query) =>
    searchOf(
      paramsOf({
        view: query.view,
        group: query.group === DEFAULT_GROUP ? null : query.group,
        sort: query.sort === DEFAULT_SORT ? null : query.sort,
      }),
    ).replace(/^\?/, ""),
}

/** Whether the copy's read failed because Linear refused the key. */
const isRefused = (status: DataSourceStatus | undefined) =>
  status?.state === "failing" &&
  status.message !== null &&
  isTextKey(status.message) &&
  status.message.key === "core.connections.read.refused"

/** Whether it failed because Linear could not be reached. */
const isOffline = (status: DataSourceStatus | undefined) =>
  status?.state === "failing" &&
  status.message !== null &&
  isTextKey(status.message) &&
  status.message.key === "core.connections.read.unreachable"

const OpenSettings = () => {
  const t = useT(LinearMessages)
  return (
    <Button variant="secondary" icon={Settings} href={SETTINGS_HREF}>
      {t("action.openSettings")}
    </Button>
  )
}

/** What the page says above the list: a limit, Linear out of reach, a key refused, a first copy. */
const Notices = ({
  ready,
  status,
}: {
  readonly ready: Ready
  readonly status: DataSourceStatus | undefined
}): ReactNode => {
  const t = useT(LinearMessages)
  const formatters = useFormatters()
  const now = useNow()
  if (ready.pausedUntil !== null && ready.pausedUntil > now) {
    return <Banner tone="waiting">{t("state.limited", { at: ready.pausedUntil })}</Banner>
  }
  if (isRefused(status)) {
    return (
      <Banner tone="danger" actions={<OpenSettings />}>
        {t("state.refused")}
      </Banner>
    )
  }
  if (isOffline(status)) {
    return (
      <Banner tone="waiting">
        {status?.readAt === null || status?.readAt === undefined
          ? t("state.offlineNever")
          : t("state.offline", { at: status.readAt })}
      </Banner>
    )
  }
  if (ready.sync.phase !== "live") {
    return (
      <Banner tone="info">
        {t("state.reading", {
          teams: formatters.list(ready.sync.teams),
          count: ready.sync.copied,
        })}
      </Banner>
    )
  }
  return ready.sync.cut ? <Banner tone="info">{t("state.cut")}</Banner> : null
}

/** `Linear is behind on 3 issues`, with the way to the card; gone at zero. */
const Behind = ({ count, onUpdate }: { readonly count: number; readonly onUpdate: () => void }) => {
  const t = useT(LinearMessages)
  if (count === 0) return null
  return (
    <Banner
      tone="info"
      icon={ArrowUp}
      actions={
        <Button variant="secondary" size="sm" onClick={onUpdate}>
          {t("behind.update")} <KeyCombo keys="Shift+U" />
        </Button>
      }
    >
      {t("behind.line", { count })}
    </Banner>
  )
}

/** The files of `views/` and `folders/` that cannot be read: each named, the others working. */
const UnreadableViews = ({ ready }: { readonly ready: Ready }) => {
  const t = useT(LinearMessages)
  return (
    <>
      {[...ready.unreadableViews, ...ready.unreadableFolders].map((one) => (
        <Banner key={one.file} tone="waiting">
          {t("views.unreadable", { file: one.file })}
        </Banner>
      ))}
    </>
  )
}

/** A view of mine that follows a view Linear no longer has: said, with a way to remove it. */
const LinearViewGone = ({
  view,
  onRemoved,
}: {
  readonly view: IssueView
  readonly onRemoved: () => void
}) => {
  const t = useT(LinearMessages)
  const remove = useAtomSet(removeViewAtom, { mode: "promiseExit" })
  return (
    <Banner
      tone="waiting"
      actions={
        <Button
          variant="secondary"
          onClick={() => void remove({ payload: { id: view.id } }).then(onRemoved)}
        >
          {t("views.remove")}
        </Button>
      }
    >
      {t("views.linearGone")}
    </Banner>
  )
}

/** The sync line of the header: when it last read, or why it does not, and a button to read now. */
const Sync = ({ status }: { readonly status: DataSourceStatus }) => {
  const formatters = useFormatters()
  const now = useNow()
  const refresh = useAtomSet(refreshAtom)
  const said =
    status.state === "limited"
      ? limitedTextOf(status.nextAt, now, formatters)
      : status.state === "failing"
        ? LinearMessages.text("sync.failing")
        : status.state === "reading"
          ? LinearMessages.text("sync.reading")
          : status.readAt === null
            ? LinearMessages.text("sync.never")
            : LinearMessages.text("sync.at", { when: formatters.relativeTime(status.readAt, now) })
  return (
    <SyncStatus
      tone={
        status.state === "reading"
          ? "working"
          : status.state === "ok" || status.state === "idle"
            ? "neutral"
            : "waiting"
      }
      label={<TextView text={said} />}
      detail={status.message === null ? undefined : <TextView text={status.message} />}
      onRefresh={() => refresh({ payload: { id: status.id } })}
    />
  )
}

/** A group's label: its state with its type's shape, a cycle, a project, a priority, a person. */
const GroupName = ({ look }: { readonly look: GroupLook }) => {
  const t = useT(LinearMessages)
  switch (look._tag) {
    case "Step":
      return t(`step.${look.step}`)
    case "State":
      return look.name
    case "Cycle":
      return look.number === null
        ? t("group.noCycle")
        : t("group.cycleNumber", { number: look.number })
    case "Project":
      return look.name ?? t("group.noProject")
    case "Priority":
      return t(`priority.${look.priority}`)
    case "Assignee":
      return look.name ?? t("group.nobody")
  }
}

/** The last text that read as a filter, `FILTER_DELAY_MS` after the last key; and why not, now. */
const useAppliedFilter = (text: string) => {
  const parsed = filterOf(text)
  const [applied, setApplied] = useState(parsed._tag === "Ok" ? text : "")
  useEffect(() => {
    if (parsed._tag === "Error") return
    const timer = setTimeout(() => setApplied(text), FILTER_DELAY_MS)
    return () => clearTimeout(timer)
  }, [text, parsed._tag])
  return { applied, error: parsed._tag === "Error" ? parsed.error.message : null }
}

/** The values the editor offers as I type, from the issues shown: teams, states, labels, people. */
const suggestionsOf = (items: ReadonlyArray<{ readonly issue: Issue }>) => {
  const of = (pick: (issue: Issue) => ReadonlyArray<string>) => [
    ...new Set(items.flatMap((item) => pick(item.issue))),
  ]
  const byField: Readonly<Record<string, ReadonlyArray<string>>> = {
    team: of((issue) => [issue.team.key]),
    state: of((issue) => [issue.state.name]),
    label: of((issue) => issue.labels.map((one) => one.name)),
    project: of((issue) => (issue.project === null ? [] : [issue.project.name])),
    parent: of((issue) => (issue.parent === null ? [] : [issue.parent.key])),
    assignee: of((issue) => (issue.assignee === null ? [] : [issue.assignee.handle])),
  }
  return (field: string) => byField[field] ?? []
}

/** The filter of a new view: the view shown (one of mine) and what is written above the list. */
const filterToSave = (view: IssueView | null, written: string): FilterGroup => {
  const parts = [view?.filter ?? "", written]
    .map((text) => filterOf(text))
    .flatMap((parsed) =>
      parsed._tag === "Ok" && parsed.filter.items.length > 0 ? [parsed.filter] : [],
    )
  const [only] = parts
  return parts.length === 1 && only !== undefined
    ? only
    : { _tag: "Group", op: "and", not: false, items: parts }
}

/**
 * `Issues`: the issues of a view (mine, all, or one I made), filtered by what I write above the
 * list (`/`), grouped and sorted as the address says. `v` saves what is shown as a view, a file
 * of the project; a view may follow a view of Linear.
 *
 * The list and the page of an issue (`/issue/:key`) are one frame: an issue opens beside the
 * list, alone when the window is narrow, and going from one issue to another changes the address
 * without remounting the list, which keeps its focus, its selection and its filter.
 */
export const IssuesPage = ({ params }: PageProps): ReactNode => {
  const openKey = params.key ?? null
  const t = useT(LinearMessages)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("issues") },
  })
  const [query, update] = useRouteQuery(CODEC, { memory: MEMORY })
  const linear = useAtomValue(linearAtom)
  const ready = AsyncResult.isSuccess(linear) && linear.value._tag === "Ready" ? linear.value : null
  const { applied, error } = useAppliedFilter(query.filter)
  const issues = useAtomValue(issuesAtom(issuesKeyOf(query.view, applied)))
  const status = useAtomValue(syncAtom).find((one) => one.key === SYNCED_KEY)
  const [editing, setEditing] = useState<FilterDraft | null>(null)
  const views = ready?.views ?? []
  const shownView = views.find((one) => one.id === query.view) ?? null
  const items = AsyncResult.isSuccess(issues) ? issues.value.items : []
  const suggestions = useMemo(() => suggestionsOf(items), [items])
  // The focused row keeps its group until the focus leaves it: a row never moves under my keys.
  const [pinned, setPinned] = useState<Pinned | null>(null)
  const ordered = useMemo(
    () => orderedItems(items, query.group, query.sort, pinned),
    [items, query.group, query.sort, pinned],
  )
  // `Backlog` and `Done` folded until opened; 200 rows, then 200 more each time.
  const [opened, setOpened] = useState<ReadonlySet<StepId>>(new Set())
  const [limit, setLimit] = useState(ROWS_AT_ONCE)
  const listKey = `${query.view}\u0000${applied}\u0000${query.group}`
  const [shownKey, setShownKey] = useState(listKey)
  if (shownKey !== listKey) {
    setShownKey(listKey)
    setOpened(new Set())
    setLimit(ROWS_AT_ONCE)
  }
  const shown = useMemo(
    () => shownOf(ordered, query.group, opened, limit, pinned),
    [ordered, query.group, opened, limit, pinned],
  )
  const pinOf = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return null
    const id =
      target.closest("[data-issue]")?.getAttribute("data-issue") ??
      target.querySelector("[data-issue]")?.getAttribute("data-issue") ??
      null
    const item = id === null ? undefined : items.find((one) => one.issue.id === id)
    return item === undefined ? null : item
  }
  const tell = useTellSession()
  const startMany = useStartMany()

  // My writes: the issues a key acts on are the checked ones, else the focused one.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [picking, setPicking] = useState<{
    readonly kind: PickerKind
    readonly issues: ReadonlyArray<Issue>
  } | null>(null)
  const [commenting, setCommenting] = useState<Issue | null>(null)
  const [focusedTeam, setFocusedTeam] = useState<string | null>(null)
  const writes = useIssueWrites()
  // `u` on a row (the checked ones with a selection), `Shift+U` for every issue Linear is behind on.
  const behind = useAtomValue(behindAtom)
  const behindItems = AsyncResult.isSuccess(behind) ? behind.value : []
  const [updating, setUpdating] = useState<ReadonlyArray<IssueItem> | null>(null)
  const updateAll = () => setUpdating(behindItems)
  const actedOn = (focused: Issue): ReadonlyArray<Issue> => {
    const checked = items.flatMap((item) => (selected.has(item.issue.id) ? [item.issue] : []))
    return checked.length > 0 ? checked : [focused]
  }
  // `Start` on the checked issues that are open, in the order the list shows them: one run each.
  const startable = shown.rows.flatMap((item) =>
    selected.has(item.issue.id) && isOpen(item.issue) ? [item.issue] : [],
  )
  const said = (count: number) => LinearMessages.text("write.done", { count })
  const assignMe = (issues: ReadonlyArray<Issue>) => {
    const me = ready?.me ?? null
    if (me === null) return
    writes.apply(
      issues,
      issues.flatMap((issue) => {
        const change = changeOf(issue, { _tag: "Assignee", person: me.id }, () => [])
        return change === null ? [] : [change]
      }),
      said,
    )
  }
  const onRowKey = (event: KeyboardEvent<HTMLElement>, item: IssueItem) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false
    // `t`: tell the session what changed in Linear under it; nothing else of mine leaves.
    if (event.key === "t") {
      if (item.drift === null) return false
      tell(item.issue, item.drift)
      return true
    }
    if (event.key === "u") {
      const ids = new Set(actedOn(item.issue).map((one) => one.id))
      setUpdating(items.filter((one) => ids.has(one.issue.id) && one.gap !== null))
      return true
    }
    if (!["s", "p", "i", "m"].includes(event.key)) return false
    const issues = event.key === "m" ? [item.issue] : actedOn(item.issue)
    // Writing off, or a team the key cannot write in: said at the gesture, never before.
    const refused = writes.refusalOf(issues)
    if (refused !== null) {
      tellRefused(refused)
      return true
    }
    switch (event.key) {
      case "s":
        setPicking({ kind: "state", issues })
        return true
      case "p":
        setPicking({ kind: "priority", issues })
        return true
      case "i":
        assignMe(issues)
        return true
      case "m":
        setCommenting(item.issue)
        return true
      default:
        return false
    }
  }
  const compose = (open: boolean) => update((now) => ({ ...now, compose: open }))
  useShortcut(
    {
      id: "linear.newIssue",
      keys: ["shift+c"],
      scope: "list",
      group: LinearMessages.text("shortcut.group"),
      label: LinearMessages.text("shortcut.newIssue"),
      run: () => compose(true),
    },
    [],
  )

  useShortcut(
    {
      id: "linear.updateLinear",
      keys: ["shift+u"],
      scope: "list",
      group: LinearMessages.text("shortcut.group"),
      label: LinearMessages.text("shortcut.updateAll"),
      run: () => setUpdating(behindItems),
    },
    [behindItems],
  )

  const openNew = (tree: FilterGroup, name = "") =>
    setEditing({ ...newFilterDraft(ISSUE_FILTER, tree), name })
  useShortcut(
    {
      id: "linear.saveView",
      keys: ["v"],
      scope: "list",
      group: LinearMessages.text("shortcut.group"),
      label: LinearMessages.text("shortcut.saveView"),
      run: () => openNew(filterToSave(shownView, query.filter)),
    },
    [shownView, query.filter],
  )

  const header = (
    <PageHeader
      title={t("list.title")}
      documentTitle={t("list.title")}
      actions={
        <div className="flex items-center gap-2">
          {status === undefined ? null : <Sync status={status} />}
          {ready === null ? null : (
            <Button variant="secondary" size="sm" icon={Plus} onClick={() => compose(true)}>
              {t("list.newIssue")}
            </Button>
          )}
        </div>
      }
    />
  )
  if (AsyncResult.isSuccess(linear) && linear.value._tag === "NotConfigured") {
    return (
      <Page header={header}>
        <EmptyState
          size="hero"
          title={t("connect.title")}
          description={t("connect.description")}
          primary={<OpenSettings />}
        />
      </Page>
    )
  }
  const select = (view: string) => update((now) => ({ ...now, view }), { replace: false })
  // The list's address, kept when an issue opens beside it and when it closes.
  const search = CODEC.encode(query)
  const known = ready?.organization !== null && ready?.organization !== undefined
  const gone =
    shownView !== null &&
    known &&
    linearViewsOf(filterToSave(shownView, "")).some(
      (id) => !(ready?.linearViews ?? []).some((one) => one.id === id),
    )
  const viewMissing =
    ready !== null && !LIST_VIEWS.some((one) => one === query.view) && shownView === null
  const page = AsyncResult.isSuccess(issues) ? issues.value : null
  const filtered = applied.trim() !== ""
  // Never read yet: the skeleton, until my issues come.
  const firstRead = status === undefined || status.readAt === null
  const labelOfView = (id: string) =>
    id === "mine"
      ? t("view.mine")
      : id === "all"
        ? t("view.all")
        : (views.find((one) => one.id === id)?.name ?? id)
  const groups = [
    ...LIST_VIEWS.map((id) => ({ id, custom: false })),
    ...views.map((one) => ({ id: one.id, custom: true })),
  ]

  const body = (() => {
    if (viewMissing) {
      return (
        <EmptyState
          title={t("list.viewMissing")}
          primary={
            <Button variant="secondary" onClick={() => select(DEFAULT_VIEW)}>
              {t("view.mine")}
            </Button>
          }
        />
      )
    }
    if (AsyncResult.isFailure(issues)) return <ErrorState title={t("list.unreadable")} />
    if (page === null || (firstRead && page.total === 0 && !isRefused(status)))
      return <ListSkeleton />
    return (
      <>
        <div
          className="contents"
          onFocusCapture={(event) => {
            const item = pinOf(event.target)
            if (item !== null && pinned?.id !== item.issue.id) {
              setPinned({ id: item.issue.id, group: groupOf(query.group, item) })
            }
          }}
          onBlurCapture={(event) => {
            if (pinOf(event.relatedTarget) === null) setPinned(null)
          }}
        >
          <List
            aria-label={t("list.title")}
            items={shown.rows}
            getKey={(item) => item.issue.id}
            selection={{ selected, onChange: setSelected }}
            selectLabel={(item) => item.issue.key}
            onKey={(event, item) => {
              setFocusedTeam(item.issue.team.key)
              return onRowKey(event, item)
            }}
            grouped={(item) => groupOf(query.group, item, pinned)}
            groupLabel={(group, count, id) => {
              const look = groupLookOf(query.group, group)
              return (
                <GroupLabel
                  id={id}
                  count={count}
                  icon={
                    look._tag === "State"
                      ? STATE_LOOKS[look.type].icon
                      : look._tag === "Step"
                        ? STEP_LOOKS[look.step].icon
                        : undefined
                  }
                >
                  <GroupName look={look} />
                </GroupLabel>
              )
            }}
            renderRow={(item) => (
              <IssueRow
                item={item}
                href={hrefOf(`${issueRoute(item.issue.key)}${search}`)}
                current={item.issue.key === openKey}
              />
            )}
          />
        </div>
        {shown.more === 0 ? null : (
          <Button
            variant="ghost"
            size="sm"
            className="self-start"
            onClick={() => setLimit((now) => now + ROWS_AT_ONCE)}
          >
            {t("list.showMore", { count: Math.min(ROWS_AT_ONCE, shown.more) })}
          </Button>
        )}
        {shown.folded.length === 0 ? null : (
          <p className="flex flex-wrap items-center gap-1 text-small text-secondary">
            {shown.folded.map((one, at) => (
              <span key={one.step} className="inline-flex items-center gap-1">
                {at === 0 ? null : <span aria-hidden>·</span>}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setOpened((now) => new Set([...now, one.step]))}
                >
                  {one.step === "done"
                    ? t("list.showDone", { count: one.count })
                    : t("list.showFolded", { count: one.count, step: t(`step.${one.step}`) })}
                </Button>
              </span>
            ))}
          </p>
        )}
      </>
    )
  })()

  return (
    <Page header={header}>
      {ready === null ? null : <Notices ready={ready} status={status} />}
      {ready === null ? null : <UnreadableViews ready={ready} />}
      <Behind count={behindItems.length} onUpdate={updateAll} />
      {gone && shownView !== null ? (
        <LinearViewGone view={shownView} onRemoved={() => select(DEFAULT_VIEW)} />
      ) : null}
      <div
        className={
          openKey === null
            ? "min-w-0"
            : "grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,30rem)]"
        }
      >
        <div className={openKey === null ? "min-w-0" : "hidden min-w-0 lg:block"}>
          <TargetListFrameView
            layout="sidebar"
            groups={groups.map((one) => ({
              view: { id: one.id, label: labelOfView(one.id) },
              all: one.id === query.view && page !== null ? page.total : null,
              stages: [],
              controls: one.custom ? (
                <IconButton
                  size="xs"
                  icon={Pencil}
                  label={t("views.edit")}
                  onClick={() => {
                    const made = views.find((view) => view.id === one.id)
                    if (made !== undefined) setEditing(draftOfNamed(ISSUE_FILTER, made))
                  }}
                  className="text-tertiary hover:text-primary"
                />
              ) : undefined,
            }))}
            afterViews={
              <div className="flex flex-col gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Plus}
                  onClick={() => openNew(filterToSave(shownView, query.filter))}
                  className="justify-start self-stretch px-2.5 text-secondary"
                >
                  {t("views.new")}
                </Button>
                {ready === null || ready.linearViews.length === 0 ? null : (
                  <FilterMenu
                    label={t("views.follow")}
                    icon={Eye}
                    mode="single"
                    value={[]}
                    options={ready.linearViews.map((one) => ({ value: one.id, label: one.name }))}
                    onChange={([id]) => {
                      const followed = ready.linearViews.find((one) => one.id === id)
                      if (followed === undefined) return
                      const parsed = filterOf(`linear_view:"${followed.id}"`)
                      if (parsed._tag === "Ok") openNew(parsed.filter, followed.name)
                    }}
                  />
                )}
              </div>
            }
            view={query.view}
            stage={null}
            onSelect={(view) => select(view)}
            empty={query.view === "mine" ? t("list.noneMine") : t("list.empty")}
            filter={query.filter}
            onFilterChange={(filter) => update((now) => ({ ...now, filter }))}
            filterPlaceholder={t("filter.placeholder")}
            loaded={page?.items.length ?? 0}
            total={page?.total ?? null}
            cap={page === null ? undefined : 500}
            matching={filtered && page !== null ? page.total : null}
            onClearFilters={() => update((now) => ({ ...now, filter: "" }))}
            toolbar={
              <FilterMenu
                label={t("group.label")}
                icon={Group}
                mode="single"
                value={[query.group]}
                options={GROUP_BYS.map((by) => ({ value: by, label: t(`group.${by}`) }))}
                onChange={([group]) =>
                  update((now) => ({
                    ...now,
                    group: GROUP_BYS.find((one) => one === group) ?? now.group,
                  }))
                }
              />
            }
            extras={
              error === null && startable.length === 0 ? undefined : (
                <>
                  {startable.length === 0 ? null : (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Play}
                      onClick={() => startMany(startable)}
                    >
                      {startable.length === 1
                        ? t("start.label")
                        : t("start.many", { count: startable.length })}
                    </Button>
                  )}
                  {error === null ? null : (
                    <p role="alert" className="text-small text-danger">
                      <TextView text={error} />
                    </p>
                  )}
                </>
              )
            }
            sort={
              <FilterMenu
                label={t("sort.label")}
                icon={ArrowUpDown}
                mode="single"
                align="end"
                value={[query.sort]}
                options={SORT_BYS.map((by) => ({ value: by, label: t(`sort.${by}`) }))}
                onChange={([sort]) =>
                  update((now) => ({
                    ...now,
                    sort: SORT_BYS.find((one) => one === sort) ?? now.sort,
                  }))
                }
              />
            }
          >
            {body}
          </TargetListFrameView>
        </div>
        {openKey === null ? null : (
          <div className="min-w-0 lg:sticky lg:top-4 lg:self-start">
            <IssuePanel issueKey={openKey} closeHref={hrefOf(`${LIST_ROUTE}${search}`)} />
          </div>
        )}
      </div>
      {picking === null ? null : (
        <ValuePicker
          kind={picking.kind}
          issues={picking.issues}
          me={ready?.me ?? null}
          onClose={() => setPicking(null)}
          onPick={(setting, statesOf) => {
            const issues = picking.issues
            setPicking(null)
            writes.apply(
              issues,
              issues.flatMap((issue) => {
                const change = changeOf(issue, setting, statesOf)
                return change === null ? [] : [change]
              }),
              said,
            )
          }}
        />
      )}
      {updating === null ? null : (
        <UpdateLinearDialog items={updating} onClose={() => setUpdating(null)} />
      )}
      {commenting === null ? null : (
        <CommentDialog issue={commenting} onClose={() => setCommenting(null)} />
      )}
      {query.compose && ready !== null ? (
        <NewIssueDialog
          teams={ready.teams.filter(
            (one) => ready.sync.teams.length === 0 || ready.sync.teams.includes(one.key),
          )}
          team={focusedTeam}
          parent={null}
          onClose={() => compose(false)}
        />
      ) : null}
      {editing === null ? null : (
        <ViewEditor
          initial={editing}
          suggestions={suggestions}
          linearViews={ready?.linearViews ?? []}
          onClose={() => setEditing(null)}
          onSaved={(made) => {
            setEditing(null)
            update((now) => ({ ...now, view: made.id, filter: "" }), { replace: false })
          }}
          onDeleted={() => {
            setEditing(null)
            select(DEFAULT_VIEW)
          }}
        />
      )}
    </Page>
  )
}
