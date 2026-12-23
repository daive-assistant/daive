import { type FilterDraft, pageField, targetKey } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Avatar,
  Button,
  Checkbox,
  EmptyState,
  FilterButton,
  FilterMenu,
  type FilterMenuOption,
  type FrameStage,
  IconButton,
  List,
  ListSkeleton,
  OpenField,
  Page,
  PageHeader,
  Popover,
  TargetListFrameView,
} from "@daive/sdk/ui"
import {
  ActivityBadge,
  CustomFilters,
  LaunchOnSelected,
  loadableOf,
  navigate,
  PagePart,
  type QueryUpdate,
  usePageContext,
  useRouteQuery,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import {
  ArrowUpDown,
  CircleDot,
  EyeOff,
  FolderGit2,
  GitMerge,
  GitPullRequest,
  Link2,
  ListFilter,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Tag,
  UserCheck,
  UserRound,
  UsersRound,
} from "lucide-react"
import { type KeyboardEvent, useState } from "react"
import { GitHubMessages } from "../../messages.ts"
import {
  type ChecksStatus,
  type GitHubState,
  PLUGIN_ID,
  type PullRequestView,
  VIEW_IDS,
} from "../../shared/model.ts"
import { parseAnyReference, referenceOf, routeOf } from "../../shared/reference.ts"
import { ChecksIcon, LabelDot, STAGE_LOOKS, STAGE_TONE } from "../components/looks.tsx"
import { PullRequestRow } from "../components/PullRequestRow.tsx"
import { SETTINGS_HREF } from "../components/Read.tsx"
import {
  LimitBanner,
  SyncBanner,
  SyncCutBanner,
  SyncError,
  SyncHeader,
  useRefresh,
  useSync,
} from "../components/Sync.tsx"
import { ViewEditor } from "../components/ViewEditor.tsx"
import { viewsAtom } from "../data/github.ts"
import {
  clearControls,
  clearFilters,
  DEFAULT_QUERY,
  type Dimension,
  draftCountOf,
  type FilterOption,
  type FrameStageModel,
  filterOptionsOf,
  frameModel,
  isNotRead,
  LIST_CODEC,
  LIST_MEMORY,
  type ListQuery,
  listPhaseOf,
  mainlineCountOf,
  memoryKeyOf,
  SORTS,
  sortedViews,
  targetRefOf,
  viewPhaseOf,
  viewRead,
} from "../model/list.ts"
import { draftOfMade, newDraft } from "../model/views.ts"

type Ready = Extract<GitHubState, { readonly _tag: "Ready" }>

/** The views I made share one line of controls: `custom`. */
type LineOf = (typeof VIEW_IDS)[number] | "custom"

const lineOf = (view: string): LineOf => VIEW_IDS.find((one) => one === view) ?? "custom"

/**
 * The controls of a view, on one line whatever the view (the list does not jump): those that
 * matter most there; "Author" only where others write, "Reviewer" where I wait for them. The
 * others go in "More" (the checks too: failed ones have their place in the views' column).
 */
const FILTERS: ReadonlyArray<{
  readonly dimension: Dimension
  readonly icon: typeof FolderGit2
  /** Shown on the line in these views, in "More" in the others. */
  readonly views: ReadonlyArray<LineOf>
}> = [
  { dimension: "repository", icon: FolderGit2, views: ["mine", "toReview", "custom"] },
  { dimension: "author", icon: UserRound, views: ["toReview", "custom"] },
  { dimension: "reviewer", icon: UsersRound, views: ["mine"] },
  { dimension: "labels", icon: Tag, views: ["mine", "toReview", "custom"] },
  { dimension: "checks", icon: CircleDot, views: [] },
  { dimension: "assignee", icon: UserCheck, views: [] },
]

/** A dimension's new values in the query. */
const withValues = (query: ListQuery, dimension: Dimension, value: ReadonlyArray<string>) => ({
  ...query,
  [dimension]: dimension === "checks" ? (value as ReadonlyArray<ChecksStatus>) : value,
})

/** "More": the controls that are not on the line, in one panel. */
const MoreFilters = ({
  dimensions,
  options,
  query,
  onQuery,
}: {
  readonly dimensions: ReadonlyArray<Dimension>
  readonly options: Readonly<Record<Dimension, ReadonlyArray<FilterMenuOption>>>
  readonly query: ListQuery
  readonly onQuery: QueryUpdate<ListQuery>
}) => {
  const t = useT(GitHubMessages)
  const active = dimensions.reduce((sum, one) => sum + query[one].length, 0)
  const toggle = (dimension: Dimension, value: string) =>
    onQuery((now) => {
      const was: ReadonlyArray<string> = now[dimension]
      return withValues(
        now,
        dimension,
        was.includes(value) ? was.filter((one) => one !== value) : [...was, value],
      )
    })
  return (
    <Popover
      align="start"
      aria-label={t("list.filter.more")}
      className="flex w-72 flex-col gap-1 p-2"
      trigger={
        <button
          type="button"
          aria-haspopup="dialog"
          className={`inline-flex h-control-md shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-body font-medium whitespace-nowrap ring-1 ring-inset transition-colors duration-fast outline-hidden focus-visible:outline-2 focus-visible:outline-focus focus-visible:ring-transparent ${
            active > 0
              ? "bg-working-soft text-accent ring-working-line"
              : "text-secondary ring-field-line hover:bg-hover/60 hover:text-primary"
          }`}
        >
          <ListFilter aria-hidden className="size-3.5 shrink-0" />
          {t("list.filter.more")}
          {active === 0 ? null : (
            <span className="min-w-4 rounded-full bg-accent px-1 text-center text-caption leading-4 font-semibold text-accent-fg tabular-nums">
              {active}
            </span>
          )}
        </button>
      }
    >
      {dimensions.map((dimension) => (
        <fieldset key={dimension} className="flex flex-col gap-0.5 pb-1">
          <legend className="px-2 pt-1 pb-1 text-caption font-semibold tracking-wider text-tertiary uppercase">
            {t(`list.filter.${dimension}`)}
          </legend>
          {options[dimension].length === 0 ? (
            <p className="px-2 py-1 text-small text-tertiary">{t("list.filter.noOption")}</p>
          ) : (
            options[dimension].map((option) => (
              <div
                key={option.value}
                className="flex min-h-8 items-center rounded-md px-2 hover:bg-hover [&_label]:flex [&_label]:min-w-0 [&_label]:flex-1 [&>div]:min-w-0 [&>div]:flex-1 [&>div]:items-center"
              >
                <Checkbox
                  checked={(query[dimension] as ReadonlyArray<string>).includes(option.value)}
                  onChange={() => toggle(dimension, option.value)}
                  label={
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      {option.leading === undefined ? null : (
                        <span className="flex size-4 shrink-0 items-center justify-center">
                          {option.leading}
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate">{option.label}</span>
                      {option.count === undefined ? null : (
                        <span className="text-small text-tertiary tabular-nums">
                          {option.count}
                        </span>
                      )}
                    </span>
                  }
                />
              </div>
            ))
          )}
        </fieldset>
      ))}
    </Popover>
  )
}

/** An option of a control as its menu shows it: a picture, a color, the shape of the checks. */
const optionOf = (
  dimension: Dimension,
  option: FilterOption,
  checksLabel: (status: ChecksStatus) => string,
): FilterMenuOption => ({
  value: option.value,
  label: dimension === "checks" ? checksLabel(option.value as ChecksStatus) : option.label,
  count: option.count,
  leading:
    option.person !== undefined ? (
      <Avatar
        name={option.person.name}
        src={option.person.avatarUrl ?? undefined}
        size="sm"
        labelled={false}
      />
    ) : dimension === "labels" ? (
      <LabelDot color={option.color ?? ""} />
    ) : dimension === "checks" ? (
      <ChecksIcon status={option.value as ChecksStatus} />
    ) : undefined,
})

/**
 * GitHub's own controls under the text filter: a menu per dimension, several values each, their
 * counts in the current place; "More" for the other dimensions; "Default branch" and "Hide
 * drafts", always on the line, each with how many it concerns.
 */
const Filters = ({
  views,
  query,
  onQuery,
}: {
  readonly views: ReadonlyArray<PullRequestView>
  readonly query: ListQuery
  readonly onQuery: QueryUpdate<ListQuery>
}) => {
  const t = useT(GitHubMessages)
  const found = filterOptionsOf(views, query)
  const options = Object.fromEntries(
    FILTERS.map(({ dimension }) => [
      dimension,
      found[dimension].map((option) =>
        optionOf(dimension, option, (status) => t(`checks.${status}`)),
      ),
    ]),
  ) as unknown as Record<Dimension, ReadonlyArray<FilterMenuOption>>
  const line = lineOf(query.view)
  const shown = FILTERS.filter((one) => one.views.includes(line))
  const more = FILTERS.filter((one) => !one.views.includes(line)).map((one) => one.dimension)
  return (
    <>
      {shown.map(({ dimension, icon }) => (
        <FilterMenu
          key={dimension}
          label={t(`list.filter.${dimension}`)}
          icon={icon}
          options={options[dimension]}
          value={query[dimension]}
          onChange={(value) => onQuery((now) => withValues(now, dimension, value))}
        />
      ))}
      {more.length === 0 ? null : (
        <MoreFilters dimensions={more} options={options} query={query} onQuery={onQuery} />
      )}
      {/* Always on the line: where a pull request goes, and whether it is ready for anyone. */}
      <FilterButton
        label={t("list.filter.mainline")}
        hint={t("list.filter.mainlineHint")}
        icon={GitMerge}
        count={mainlineCountOf(views, query)}
        active={query.mainline}
        onClick={() => onQuery((now) => ({ ...now, mainline: !now.mainline }))}
      />
      <FilterButton
        label={t("list.filter.hideDrafts")}
        icon={EyeOff}
        count={draftCountOf(views, query)}
        active={!query.drafts}
        onClick={() => onQuery((now) => ({ ...now, drafts: !now.drafts }))}
      />
    </>
  )
}

/** The order of the list, at the end of the text filter's line. */
const SortMenu = ({
  query,
  onQuery,
}: {
  readonly query: ListQuery
  readonly onQuery: QueryUpdate<ListQuery>
}) => {
  const t = useT(GitHubMessages)
  return (
    <FilterMenu
      mode="single"
      label={t("list.sort")}
      icon={ArrowUpDown}
      align="end"
      options={SORTS.map((sort) => ({ value: sort, label: t(`list.sort.${sort}`) }))}
      value={[query.sort]}
      onChange={([sort]) => {
        const next = SORTS.find((one) => one === sort)
        if (next !== undefined) onQuery((now) => ({ ...now, sort: next }))
      }}
    />
  )
}

export const NotConfigured = () => {
  const t = useT(GitHubMessages)
  return (
    <EmptyState
      size="hero"
      icon={GitPullRequest}
      title={t("list.notConfigured.title")}
      description={t("list.notConfigured.body")}
      primary={
        <Button variant="primary" icon={Settings} href={SETTINGS_HREF}>
          {t("list.notConfigured.action")}
        </Button>
      }
    />
  )
}

/** A stage or a block of the model as the frame draws it: its icon and tone, its words. */
const frameStageOf = ({ info, count }: FrameStageModel): FrameStage => {
  const look = STAGE_LOOKS[info.id]
  return {
    id: info.id,
    label: info.label,
    rule: info.rule,
    tone: STAGE_TONE[look.tone],
    icon: look.icon,
    attention: info.attention,
    count,
    empty: info.empty,
  }
}

const ReadyList = ({
  state,
  query,
  onQuery,
  onSelect,
  onEdit,
}: {
  readonly state: Ready
  readonly query: ListQuery
  readonly onQuery: QueryUpdate<ListQuery>
  readonly onSelect: (view: string, stage: string | null) => void
  /** Opens the editor of a view or a filter: a new one (`null`) or one I made. */
  readonly onEdit: (what: "view" | "filter", id: string | null) => void
}) => {
  const t = useT(GitHubMessages)
  const text = useText()
  // The rows I selected, by `targetKey`: what `Launch on 12` launches on, as a batch.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const phase = listPhaseOf(state.views)
  // Nothing ever read (nor kept from before), and the read fails: an error, never an empty list.
  const failing = state.views.find((view) => isNotRead(view.status))?.status ?? null
  if (phase === "error" && failing !== null) {
    return <SyncError of="pullRequests" status={failing} settingsHref={SETTINGS_HREF} />
  }
  if (phase !== "rows") return <ListSkeleton />
  const views = sortedViews(state.views, query.sort)
  const model = frameModel({
    views,
    stages: state.stages,
    filters: state.filters.map((one) => one.id),
    query,
  })
  const shown = model.view
  // A view not read yet (one I just made): it says so, never that it is empty.
  const unread = shown === null ? null : viewPhaseOf(shown)
  // What is selected among the rows shown, in their order.
  const chosen = model.rows
    .map((item) => targetRefOf(item.pullRequest))
    .filter((ref) => selected.has(targetKey(ref)))
  const empty =
    unread === "loading"
      ? GitHubMessages.text("list.firstRead")
      : unread === "error"
        ? GitHubMessages.text("list.notRead.pullRequests")
        : (model.empty ?? undefined)
  return (
    <div className="flex flex-col gap-4">
      {/* In the page context: what the list shows. */}
      <PagePart
        part={{
          owner: PLUGIN_ID,
          kind: "pullRequestList",
          fields: {
            view: pageField.technical(shown?.view.id ?? null),
            stage: pageField.technical(model.stage),
            block: pageField.technical(model.block),
            customFilter: pageField.technical(model.customFilter),
            filter: pageField.written(query.q),
            rows: pageField.technical(model.rows.length),
            loaded: pageField.technical(model.loaded),
            visible: pageField.reference(model.rows.map((item) => referenceOf(item.pullRequest))),
          },
        }}
      />
      <SyncBanner
        status={shown?.status ?? null}
        settingsHref={SETTINGS_HREF}
        read={shown === null ? false : viewRead(shown)}
      />
      <LimitBanner limit={state.limit} refused={state.refused} />
      <SyncCutBanner cut={state.cut} settingsHref={SETTINGS_HREF} />
      {/*
       * The frame the host's `TargetListFrame` draws, fed by the plugin's views rather than by
       * catalog snapshots (they carry what GitHub's own controls, sorts and views read); each row
       * gets what the host's gives it: the activity badge, the next step and the actions menu.
       */}
      <TargetListFrameView
        layout="sidebar"
        groups={model.groups.map((group) => ({
          view: { id: group.view.id, label: group.view.label },
          all: group.all,
          stages: group.stages.map(frameStageOf),
          blocks: group.blocks.map(frameStageOf),
          controls: group.view.custom ? (
            <IconButton
              size="xs"
              icon={Pencil}
              label={t("views.edit", { view: text(group.view.label) })}
              onClick={() => onEdit("view", group.view.id)}
              className="text-tertiary hover:text-primary"
            />
          ) : undefined,
        }))}
        afterViews={
          <Button
            size="sm"
            variant="ghost"
            icon={Plus}
            onClick={() => onEdit("view", null)}
            className="justify-start self-stretch px-2.5 text-secondary"
          >
            {t("views.add")}
          </Button>
        }
        view={shown?.view.id ?? query.view}
        stage={model.stage}
        onSelect={onSelect}
        block={model.block}
        onBlock={(block) => onQuery((now) => ({ ...now, block }))}
        rule={model.rule ?? undefined}
        empty={empty}
        filter={query.q}
        onFilterChange={(q) => onQuery((now) => ({ ...now, q }))}
        filterPlaceholder={t("list.search")}
        loaded={model.loaded}
        total={null}
        matching={model.matching}
        toolbar={
          <>
            <Filters views={state.views} query={query} onQuery={onQuery} />
            <CustomFilters
              filters={state.filters.map((one) => ({ id: one.id, label: literal(one.name) }))}
              value={model.customFilter}
              onChange={(filter) => onQuery((now) => ({ ...now, filter }))}
              onAdd={() => onEdit("filter", null)}
              onEdit={(filter) => onEdit("filter", filter)}
            />
          </>
        }
        extras={chosen.length === 0 ? undefined : <LaunchOnSelected targets={chosen} />}
        sort={<SortMenu query={query} onQuery={onQuery} />}
        // In the views' column a block is a place, not a filter: it stays.
        onClearFilters={() => onQuery((now) => ({ ...clearFilters(now), block: now.block }))}
      >
        <List
          aria-label={t("list.title")}
          items={model.rows}
          getKey={(item) => targetKey(targetRefOf(item.pullRequest))}
          selection={{ selected, onChange: setSelected }}
          onKey={(event, item) => opensOnGitHub(event, item.pullRequest.url)}
          selectLabel={(item) => t("list.select", { reference: referenceOf(item.pullRequest) })}
          renderRow={(item) => (
            <PullRequestRow
              item={item}
              shownLabels={query.labels}
              activity={<ActivityBadge target={targetRefOf(item.pullRequest)} />}
            />
          )}
        />
      </TargetListFrameView>
    </div>
  )
}

/** `o` on a row: its page on GitHub. */
export const opensOnGitHub = (event: KeyboardEvent<HTMLElement>, url: string): boolean => {
  if (event.key !== "o" || event.metaKey || event.ctrlKey || event.altKey) return false
  window.open(url, "_blank", "noopener,noreferrer")
  return true
}

/** "owner/repo#123 or GitHub link" then "Open": a pull request or an issue in one step. */
export const OpenByReference = ({ origin }: { readonly origin: string }) => {
  const t = useT(GitHubMessages)
  return (
    <OpenField
      label={t("open.label")}
      placeholder={t("open.placeholder")}
      icon={Link2}
      submitLabel={t("open.submit")}
      className="w-full sm:w-[25rem]"
      onSubmit={(typed) => {
        const ref = parseAnyReference(typed, origin)
        if (ref === null) return t("open.invalid")
        navigate(routeOf(ref))
        return null
      }}
    />
  )
}

/** `#/p/github/pull-requests`: my pull requests, those I review and my views, by stage. */
export const PullRequestsPage = () => {
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("pullRequests") },
  })
  const t = useT(GitHubMessages)
  const views = useAtomValue(viewsAtom)
  const sync = useSync("pullRequests")
  const refresh = useRefresh("pullRequests")
  const [query, go, recalled] = useRouteQuery(LIST_CODEC, { memory: LIST_MEMORY })
  // Only once GitHub is configured: the reads' status, opening by reference and my views.
  const ready = views._tag === "Success" && views.value._tag === "Ready" ? views.value : null
  const [editing, setEditing] = useState<{
    readonly what: "view" | "filter"
    readonly draft: FilterDraft
  } | null>(null)
  const onSelect = (nextView: string, stage: string | null) => {
    if (ready?.views.some((one) => one.view.id === nextView) !== true) return
    go((now) => ({
      ...(nextView === now.view ? now : { ...recalled(memoryKeyOf(nextView)), view: nextView }),
      stage,
      block: null,
    }))
  }
  /** A view saved or removed: the list shows it, or my pull requests. */
  const show = (view: string) => {
    setEditing(null)
    go(() => ({ ...DEFAULT_QUERY, view }))
  }
  /**
   * A filter saved: applied to the view shown, in place of the controls it started from; removed:
   * the view without it.
   */
  const apply = (filter: string | null) => {
    setEditing(null)
    go((now) => (filter === null ? { ...now, filter } : { ...clearControls(now), filter }))
  }
  return (
    <Page
      width="full"
      header={
        <PageHeader
          title={t("list.title")}
          documentTitle={t("list.title")}
          description={t("list.subtitle")}
          toolbar={
            ready === null ? undefined : (
              <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                <OpenByReference origin={ready.origin} />
                <span className="flex h-control-md items-center gap-3">
                  <SyncHeader status={sync} />
                  <Button
                    variant="secondary"
                    icon={RefreshCw}
                    onClick={refresh}
                    pending={sync?.state === "reading"}
                  >
                    {t("list.refresh")}
                  </Button>
                </span>
              </div>
            )
          }
        />
      }
    >
      <AsyncContent
        state={loadableOf(views)}
        skeleton={<ListSkeleton />}
        errorTitle={t("list.loadFailed")}
      >
        {(state) =>
          state._tag === "NotConfigured" ? (
            <NotConfigured />
          ) : (
            <ReadyList
              state={state}
              query={query}
              onQuery={go}
              onSelect={onSelect}
              onEdit={(what, id) => {
                if (id === null) {
                  setEditing({ what, draft: newDraft(query) })
                  return
                }
                const made = (what === "view" ? state.customViews : state.filters).find(
                  (one) => one.id === id,
                )
                if (made !== undefined) setEditing({ what, draft: draftOfMade(made) })
              }}
            />
          )
        }
      </AsyncContent>
      {editing === null || ready === null ? null : (
        <ViewEditor
          key={`${editing.what}:${editing.draft.id ?? "new"}`}
          what={editing.what}
          initial={editing.draft}
          views={ready.views}
          synced={ready.synced}
          query={query}
          me={ready.me}
          onClose={() => setEditing(null)}
          onSaved={(made) => (editing.what === "view" ? show(made.id) : apply(made.id))}
          onDeleted={() => (editing.what === "view" ? show(DEFAULT_QUERY.view) : apply(null))}
        />
      )}
    </Page>
  )
}
