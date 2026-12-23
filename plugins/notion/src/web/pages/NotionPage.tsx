import { type DataSourceStatus, limitedTextOf, pageField, targetKey } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  EmptyState,
  ErrorState,
  GroupLabel,
  IconButton,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  SyncStatus,
  TargetListFrameView,
  useNow,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  hrefOf,
  LaunchOnSelected,
  navigate,
  type PageProps,
  paramsOf,
  type QueryCodec,
  searchOf,
  usePageContext,
  useRouteQuery,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  CircleCheck,
  FileQuestion,
  Globe,
  Inbox,
  Pencil,
  Plus,
  SearchX,
  SquarePen,
} from "lucide-react"
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useState } from "react"
import { NotionMessages } from "../../messages.ts"
import {
  addressOf,
  type Follow,
  type FollowState,
  filterOf,
  type NotionReady,
  PAGE_KIND,
  type PageItem,
  PLUGIN_ID,
  pageRoute,
  parsePage,
} from "../../shared/index.ts"
import { useTellSession } from "../components/DriftNote.tsx"
import { FollowDialog } from "../components/FollowDialog.tsx"
import { GROUP_LOOKS, useTitle } from "../components/looks.tsx"
import { useNewNote } from "../components/NoteDialog.tsx"
import { FailureNotice, FollowNotices, OpenSettings } from "../components/Notices.tsx"
import { ChangedElsewhere, PagesBeside } from "../components/Opened.tsx"
import { openOutside, PageAside } from "../components/PageAside.tsx"
import { PageRow } from "../components/PageRow.tsx"
import {
  chosenAtom,
  followedSyncAtom,
  noPagesAtom,
  notionAtom,
  openedSyncAtom,
  pagesAtom,
  pagesKeyOf,
  refreshAtom,
} from "../data/notion.ts"
import {
  type DatabaseState,
  failureOf,
  groupOf,
  isDatabase,
  LIST_GROUPS,
  type Place,
  placeOf,
  shownOf,
  statusesOf,
} from "../model/list.ts"
import { followsHere, notionHref } from "../model/page.ts"

/** The list's own route in the app. */
const LIST_ROUTE = `/p/${PLUGIN_ID}`

/** How long the filter waits after the last key before the list follows it. */
const FILTER_DELAY_MS = 250

/** The page's address: `?follow=<id>&filter=…`, and `new=follow&address=…` while I follow. */
interface PageQuery {
  /** `null`: the first database I follow. */
  readonly follow: string | null
  readonly filter: string
  readonly following: boolean
  /** What `Follow` opens with. */
  readonly address: string
}

const CODEC: QueryCodec<PageQuery> = {
  decode: (params) => ({
    follow: params.get("follow"),
    filter: params.get("filter") ?? "",
    following: params.get("new") === "follow",
    address: params.get("address") ?? "",
  }),
  encode: (query) =>
    searchOf(
      paramsOf({
        follow: query.follow,
        filter: query.filter,
        new: query.following ? "follow" : null,
        address: query.following ? query.address : "",
      }),
    ),
}

/** `Synced 20 seconds ago`, or why not, and a button to read again what is on screen. */
const Sync = ({ statuses }: { readonly statuses: ReadonlyArray<DataSourceStatus> }) => {
  const formatters = useFormatters()
  const now = useNow()
  const refresh = useAtomSet(refreshAtom)
  const status = statuses[0]
  if (status === undefined) return null
  const said =
    status.state === "limited"
      ? limitedTextOf(status.nextAt, now, formatters)
      : status.state === "failing"
        ? NotionMessages.text("sync.failing")
        : status.state === "reading"
          ? NotionMessages.text("sync.reading")
          : status.readAt === null
            ? NotionMessages.text("sync.never")
            : NotionMessages.text("sync.at", {
                when: formatters.relativeTime(status.readAt, Math.max(now, status.readAt)),
              })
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
      onRefresh={() => {
        for (const one of statuses) refresh({ payload: { id: one.id } })
      }}
    />
  )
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

/**
 * The rows of a database I follow: what changed under a session first, then by status group, those
 * done folded; the latest edit first when it has no status. Rows that cannot be read any more
 * stay, greyed.
 */
const Rows = ({
  state,
  failing,
  filter,
  openId,
  hrefOfPage,
  selected,
  onSelected,
  onClear,
}: {
  readonly state: DatabaseState
  /** Nothing can be read now, which the page says above the list. */
  readonly failing: boolean
  readonly filter: string
  readonly openId: string | null
  readonly hrefOfPage: (id: string) => string
  readonly selected: ReadonlySet<string>
  readonly onSelected: (selected: ReadonlySet<string>) => void
  readonly onClear: () => void
}) => {
  const t = useT(NotionMessages)
  const titleOf = useTitle()
  const tell = useTellSession()
  const [done, setDone] = useState(false)
  const atom = pagesAtom(pagesKeyOf(state.follow.id, filter))
  const result = useAtomValue(atom)
  const again = useAtomRefresh(atom)
  const choose = useAtomSet(chosenAtom)
  const byStatus = state.follow.what.use.status !== null
  const page = AsyncResult.isSuccess(result) ? result.value : null
  const shown = useMemo(
    () => (page === null ? null : shownOf(page, { byStatus, done })),
    [page, byStatus, done],
  )
  if (AsyncResult.isFailure(result)) {
    return (
      <ErrorState
        title={t("list.unreadable")}
        message={<TextView text={causeTextOf(result.cause)} />}
        onRetry={again}
      />
    )
  }
  if (page === null || shown === null) return <ListSkeleton />
  if (page.items.length === 0) {
    // Nothing read yet: why is said above the list, and there is no row to speak of.
    if (state.readAt === null) return failing ? null : <ListSkeleton />
    return filter.trim() === "" ? (
      <EmptyState icon={Inbox} title={t("state.empty")} />
    ) : (
      <EmptyState
        icon={SearchX}
        title={t("state.noMatch")}
        secondary={
          <Button size="sm" variant="ghost" onClick={onClear}>
            {t("filter.clear")}
          </Button>
        }
      />
    )
  }
  const onKey = (event: KeyboardEvent<HTMLElement>, item: PageItem): boolean => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false
    if (event.key === "o") {
      openOutside(notionHref(item.page))
      return true
    }
    if (event.key === "t" && item.drifted) {
      tell(item.page.id)
      return true
    }
    return false
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: it only tells the links inside followed. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Enter on a row is a click on its link. */}
      <div
        className={state.failure?.kind === "missing" ? "min-w-0 opacity-60" : "min-w-0"}
        onClick={(event) => {
          if (!followsHere(event) || !(event.target instanceof Element)) return
          const href = event.target.closest("a")?.getAttribute("href")
          const item = shown.rows.find((one) => hrefOfPage(one.page.id) === href)
          if (item !== undefined) choose(item.page.id)
        }}
      >
        <List
          aria-label={state.follow.name}
          items={shown.rows}
          getKey={(item) => item.page.id}
          selection={{ selected, onChange: onSelected }}
          selectLabel={(item) => item.page.key ?? titleOf(item.page.title)}
          onKey={onKey}
          {...(byStatus
            ? {
                grouped: groupOf,
                groupLabel: (group: string, count: number, id: string) => {
                  const known = LIST_GROUPS.find((one) => one === group) ?? "none"
                  return (
                    <GroupLabel id={id} count={count} icon={GROUP_LOOKS[known].icon}>
                      {t(`group.${known}`)}
                    </GroupLabel>
                  )
                },
              }
            : {})}
          renderRow={(item) => (
            <PageRow
              item={item}
              state={state}
              href={hrefOfPage(item.page.id)}
              current={item.page.id === openId}
            />
          )}
        />
      </div>
      {shown.folded === 0 ? null : (
        <Button
          variant="ghost"
          size="sm"
          icon={CircleCheck}
          className="self-start"
          onClick={() => setDone(true)}
        >
          {t("list.showDone", { count: shown.folded })}
        </Button>
      )}
      {page.total > page.items.length ? (
        <p role="status" className="text-small text-secondary">
          {t("state.more", { shown: page.items.length, total: page.total })}
        </p>
      ) : null}
    </div>
  )
}

/**
 * Of the rows of the list: the targets of the checked ones, in its order, those the filter hides
 * left out; and the pages of `drifted` that are not among them, none before the list is read.
 */
const useListed = (
  place: Place,
  filter: string,
  selected: ReadonlySet<string>,
  drifted: ReadonlyArray<string>,
) => {
  const result = useAtomValue(
    place._tag === "Database" ? pagesAtom(pagesKeyOf(place.state.follow.id, filter)) : noPagesAtom,
  )
  const items = AsyncResult.isSuccess(result) ? result.value.items : []
  const waits = place._tag === "Database" && AsyncResult.isInitial(result)
  return {
    chosen: items.flatMap(({ page }) =>
      selected.has(page.id) ? [{ kind: PAGE_KIND, id: page.id }] : [],
    ),
    elsewhere: waits ? [] : drifted.filter((id) => !items.some(({ page }) => page.id === id)),
  }
}

/** The page once Notion is set up: what I follow and opened, the rows, a page beside them. */
const Body = ({
  ready,
  openId,
  query,
  onQuery,
  onEdit,
}: {
  readonly ready: NotionReady
  readonly openId: string | null
  readonly query: PageQuery
  readonly onQuery: (change: Partial<PageQuery>, push?: boolean) => void
  readonly onEdit: (state: FollowState) => void
}) => {
  const t = useT(NotionMessages)
  const { applied, error } = useAppliedFilter(query.filter)
  const place = placeOf(ready.followed, query.follow)
  const state = place._tag === "Database" ? place.state : null
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const { chosen, elsewhere } = useListed(place, applied, selected, ready.drifted)
  // The list's address, kept when a page opens beside it and when it closes.
  const search = CODEC.encode({ ...query, following: false, address: "" })
  const hrefOfPage = (id: string) => hrefOf(`${pageRoute(id)}${search}`)
  const failure = failureOf(ready, state?.failure ?? null)
  const select = (follow: string) => {
    setSelected(new Set())
    onQuery({ follow, filter: "" }, true)
  }
  const follow = (
    <Button icon={Plus} onClick={() => onQuery({ following: true })}>
      {t("list.follow")}
    </Button>
  )
  return (
    <>
      {failure === null ? null : (
        <FailureNotice
          failure={failure}
          readAt={state?.readAt ?? null}
          name={state?.follow.name ?? t("list.title")}
          of="rows"
        />
      )}
      {state === null ? null : <FollowNotices state={state} onEdit={() => onEdit(state)} />}
      <div
        className={
          openId === null
            ? "min-w-0"
            : "grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,30rem)]"
        }
      >
        <div className={openId === null ? "min-w-0" : "hidden min-w-0 lg:block"}>
          <TargetListFrameView
            layout="sidebar"
            groups={ready.followed.filter(isDatabase).map((one) => ({
              view: { id: one.follow.id, label: <FollowName state={one} /> },
              all: one.rows,
              stages: [],
              controls: (
                <IconButton
                  size="xs"
                  icon={Pencil}
                  label={t("follow.edit.one", { name: one.follow.name })}
                  onClick={() => onEdit(one)}
                  className="text-tertiary hover:text-primary"
                />
              ),
            }))}
            afterViews={
              <PagesBeside
                followed={ready.followed.filter((one) => !isDatabase(one))}
                opened={ready.opened}
                drifted={ready.drifted}
                openId={openId}
                hrefOfPage={hrefOfPage}
                onEdit={onEdit}
                onClosed={(id) => {
                  if (id === openId) navigate(`${LIST_ROUTE}${search}`)
                }}
              />
            }
            view={state?.follow.id ?? ""}
            stage={null}
            onSelect={select}
            filter={query.filter}
            onFilterChange={(filter) => onQuery({ filter })}
            filterPlaceholder={t("filter.placeholder")}
            // The list says itself what it is without rows: the frame always draws it.
            loaded={1}
            total={null}
            extras={
              error === null && chosen.length === 0 ? undefined : (
                <>
                  <LaunchOnSelected targets={chosen} />
                  {error === null ? null : (
                    <p role="alert" className="text-small text-danger">
                      <TextView text={error} />
                    </p>
                  )}
                </>
              )
            }
          >
            <ChangedElsewhere ids={elsewhere} openId={openId} hrefOfPage={hrefOfPage} />
            {state !== null ? (
              <Rows
                key={state.follow.id}
                state={state}
                failing={failure !== null}
                filter={applied}
                openId={openId}
                hrefOfPage={hrefOfPage}
                selected={selected}
                onSelected={setSelected}
                onClear={() => onQuery({ filter: "" })}
              />
            ) : place._tag === "Missing" ? (
              <EmptyState
                icon={FileQuestion}
                title={t("list.missing")}
                primary={
                  <Button
                    variant="secondary"
                    onClick={() => onQuery({ follow: null, filter: "" }, true)}
                  >
                    {t("list.followed")}
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={Inbox}
                title={t(ready.followed.length === 0 ? "list.none" : "list.noDatabase")}
                description={t(
                  ready.followed.length === 0
                    ? "list.none.description"
                    : "list.noDatabase.description",
                )}
                primary={follow}
              />
            )}
          </TargetListFrameView>
        </div>
        {openId === null ? null : (
          <div className="min-w-0 lg:sticky lg:top-4 lg:self-start">
            <PageAside
              key={openId}
              id={openId}
              ready={ready}
              closeHref={hrefOf(`${LIST_ROUTE}${search}`)}
              followHref={hrefOf(
                `${pageRoute(openId)}${CODEC.encode({ ...query, following: true, address: addressOf(openId) })}`,
              )}
            />
          </div>
        )}
      </div>
    </>
  )
}

/** A followed database in the column: its name, whether my notes go there, who else writes. */
const FollowName = ({ state }: { readonly state: DatabaseState }) => {
  const t = useT(NotionMessages)
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span className="truncate">{state.follow.name}</span>
      {state.follow.what.notes ? (
        <span className="inline-flex shrink-0" title={t("list.notes")}>
          <SquarePen aria-hidden className="size-3.5 text-tertiary" />
          <span className="sr-only">{t("list.notes")}</span>
        </span>
      ) : null}
      {state.follow.outside ? (
        <span className="inline-flex shrink-0" title={t("list.outside")}>
          <Globe aria-hidden className="size-3.5 text-tertiary" />
          <span className="sr-only">{t("list.outside")}</span>
        </span>
      ) : null}
    </span>
  )
}

/**
 * `Notion`: the databases and pages I follow, the pages I opened today, and a page beside them.
 *
 * The list and the page of a page (`/page/:id`) are one frame: a page opens beside the list, alone
 * when the window is narrow, and going from one to another changes the address without remounting
 * the list, which keeps its focus, its selection and its filter.
 */
export const NotionPage = ({ params }: PageProps): ReactNode => {
  const t = useT(NotionMessages)
  const asked = params.id ?? null
  // An id as Notion writes it in an address opens too; anything else is no page.
  const openId = asked === null ? null : parsePage(asked)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: {
      page: pageField.technical(openId === null ? "list" : "page"),
      ...(openId === null
        ? {}
        : { target: pageField.reference(targetKey({ kind: PAGE_KIND, id: openId })) }),
    },
  })
  const [query, update] = useRouteQuery(CODEC)
  const notion = useAtomValue(notionAtom)
  const again = useAtomRefresh(notionAtom)
  const ready = AsyncResult.isSuccess(notion) && notion.value._tag === "Ready" ? notion.value : null
  const followedSync = useAtomValue(followedSyncAtom)
  const openedSync = useAtomValue(openedSyncAtom)
  const newNote = useNewNote()
  const choose = useAtomSet(chosenAtom)
  const [opened, setEditing] = useState<FollowState | null>(null)
  // As it is now: its properties may be read while I change it.
  const editing = ready?.followed.find((one) => one.follow.id === opened?.follow.id) ?? opened
  const onQuery = (change: Partial<PageQuery>, push = false) =>
    update((now) => ({ ...now, ...change }), { replace: !push })
  const closeFollow = () => onQuery({ following: false, address: "" })

  const place = placeOf(ready?.followed ?? [], query.follow)
  const statuses = statusesOf(followedSync, openedSync, {
    follow: place._tag === "Database" ? place.state.follow.id : null,
    page: openId,
  })
  const header = (
    <PageHeader
      title={t("list.title")}
      documentTitle={t("list.title")}
      actions={
        ready === null ? undefined : (
          <div className="flex items-center gap-2">
            <Sync statuses={statuses} />
            <Button variant="secondary" size="sm" icon={SquarePen} onClick={newNote}>
              {t("list.new")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={Plus}
              onClick={() => onQuery({ following: true })}
            >
              {t("list.follow")}
            </Button>
          </div>
        )
      }
    />
  )
  if (AsyncResult.isFailure(notion)) {
    return (
      <Page header={header}>
        <ErrorState
          title={t("state.loadFailed")}
          message={<TextView text={causeTextOf(notion.cause)} />}
          onRetry={again}
        />
      </Page>
    )
  }
  if (!AsyncResult.isSuccess(notion)) {
    return (
      <Page header={header}>
        <ListSkeleton />
      </Page>
    )
  }
  if (ready === null) {
    return (
      <Page header={header}>
        <EmptyState
          size="hero"
          title={t("connect.title")}
          description={t("connect.description")}
          primary={<OpenSettings primary />}
        />
      </Page>
    )
  }
  if (asked !== null && openId === null) {
    return (
      <Page header={header}>
        <EmptyState
          size="hero"
          icon={FileQuestion}
          title={t("state.notFound")}
          primary={
            <Button variant="secondary" href={hrefOf(LIST_ROUTE)}>
              {t("list.title")}
            </Button>
          }
        />
      </Page>
    )
  }
  const onSaved = (follow: Follow) => {
    setEditing(null)
    if (follow.what._tag === "Database") {
      onQuery({ follow: follow.id, filter: "", following: false, address: "" })
    } else {
      choose(follow.what.page)
      navigate(
        `${pageRoute(follow.what.page)}${CODEC.encode({ ...query, following: false, address: "" })}`,
      )
    }
  }
  return (
    <Page header={header}>
      <Body ready={ready} openId={openId} query={query} onQuery={onQuery} onEdit={setEditing} />
      {query.following ? (
        <FollowDialog
          key="new"
          state={null}
          address={query.address}
          followed={ready.followed}
          onClose={closeFollow}
          onSaved={onSaved}
          onRemoved={closeFollow}
        />
      ) : editing === null ? null : (
        <FollowDialog
          key={editing.follow.id}
          state={editing}
          address=""
          followed={ready.followed}
          onClose={() => setEditing(null)}
          onSaved={() => setEditing(null)}
          onRemoved={() => {
            setEditing(null)
            onQuery({ follow: null, filter: "" })
          }}
        />
      )}
    </Page>
  )
}
