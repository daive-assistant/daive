import type { DataSourceStatus, TargetRef, TargetSummary, Text } from "@daive/sdk/contracts"
import {
  listParam,
  oneOfParam,
  paramsOf,
  type QueryCodec,
  type QueryMemory,
  searchOf,
} from "@daive/sdk/web"
import {
  type LabelLook,
  MERGE_REQUEST_KIND,
  type MergeRequest,
  type MergeRequestItem,
  type MergeRequestView,
  PIPELINE_STATUSES,
  type PipelineStatus,
  PLUGIN_ID,
  type Reviewer,
  STAGE_IDS,
  type StageId,
  type StageInfo,
  VIEW_IDS,
  type ViewInfo,
} from "../../shared/model.ts"
import { parseReference, referenceOf } from "../../shared/reference.ts"

/**
 * What the list of merge requests shows, from the views the server sends and the route's query:
 * pure, so that it is tested without a browser.
 */

/** The orders of the list. */
export const SORTS = [
  "updated",
  "stale",
  "created",
  "oldest",
  "smallest",
  "threads",
  "title",
  "project",
] as const
export type Sort = (typeof SORTS)[number]

/** The dimensions GitLab's own controls narrow on, several values each. */
export const DIMENSIONS = [
  "project",
  "author",
  "reviewer",
  "assignee",
  "labels",
  "pipeline",
] as const
export type Dimension = (typeof DIMENSIONS)[number]

/** The list's state, kept in the route's query (`?view=toReview&stage=ready&reviewer=bob,alice`). */
export interface ListQuery {
  /** A fixed view (`mine`, `toReview`) or one I made (`v1`); an unknown one shows the first. */
  readonly view: string
  readonly stage: string | null
  /** The block shown, a place of its view beside its stages (`conflicts`); `null` for none. */
  readonly block: string | null
  /** A filter I made (`f1`) applied to the view, `null` for none. */
  readonly filter: string | null
  readonly q: string
  readonly project: ReadonlyArray<string>
  readonly author: ReadonlyArray<string>
  readonly reviewer: ReadonlyArray<string>
  readonly assignee: ReadonlyArray<string>
  /** Every one must be on the merge request. */
  readonly labels: ReadonlyArray<string>
  readonly pipeline: ReadonlyArray<PipelineStatus>
  /** Drafts shown; `drafts=0` hides them. */
  readonly drafts: boolean
  /** Only those into their project's default branch: `mainline=1`. */
  readonly mainline: boolean
  readonly sort: Sort
}

export const DEFAULT_QUERY: ListQuery = {
  view: "mine",
  stage: null,
  block: null,
  filter: null,
  q: "",
  project: [],
  author: [],
  reviewer: [],
  assignee: [],
  labels: [],
  pipeline: [],
  drafts: true,
  mainline: false,
  sort: "updated",
}

/** A fixed view, or one I made (`v1`, as the server names them); else my merge requests. */
const viewOfParam = (view: string | null): string =>
  view !== null && ((VIEW_IDS as ReadonlyArray<string>).includes(view) || /^v[0-9]+$/.test(view))
    ? view
    : DEFAULT_QUERY.view

export const queryOfParams = (params: URLSearchParams): ListQuery => ({
  view: viewOfParam(params.get("view")),
  stage: params.get("stage"),
  block: params.get("block"),
  filter: params.get("filter"),
  q: params.get("q") ?? "",
  project: listParam(params, "project"),
  author: listParam(params, "author"),
  reviewer: listParam(params, "reviewer"),
  assignee: listParam(params, "assignee"),
  labels: listParam(params, "labels"),
  pipeline: listParam(params, "pipeline").filter((one): one is PipelineStatus =>
    (PIPELINE_STATUSES as ReadonlyArray<string>).includes(one),
  ),
  drafts: params.get("drafts") !== "0",
  mainline: params.get("mainline") === "1",
  sort: oneOfParam(params, "sort", SORTS) ?? DEFAULT_QUERY.sort,
})

/** The query of the route for `query`: only what differs from the defaults. */
export const paramsOfQuery = (query: ListQuery): string =>
  searchOf(
    paramsOf({
      view: query.view === DEFAULT_QUERY.view ? null : query.view,
      stage: query.stage,
      block: query.block,
      filter: query.filter,
      q: query.q.trim() === "" ? null : query.q,
      project: query.project,
      author: query.author,
      reviewer: query.reviewer,
      assignee: query.assignee,
      labels: query.labels,
      pipeline: query.pipeline,
      drafts: query.drafts ? null : "0",
      mainline: query.mainline ? "1" : null,
      sort: query.sort === DEFAULT_QUERY.sort ? null : query.sort,
    }),
  )

/** The list's query in its route. */
export const LIST_CODEC: QueryCodec<ListQuery> = { decode: queryOfParams, encode: paramsOfQuery }

/** Where the filters of the view `view` are remembered, in this browser. */
export const memoryKeyOf = (view: string) => `daive.${PLUGIN_ID}.list.${view}`

const pickFilters = (query: ListQuery) => ({
  filter: query.filter,
  q: query.q,
  project: query.project,
  author: query.author,
  reviewer: query.reviewer,
  assignee: query.assignee,
  labels: query.labels,
  pipeline: query.pipeline,
  drafts: query.drafts,
  mainline: query.mainline,
  sort: query.sort,
})

/** The filters of a query alone, to remember them per view (not the stage, which a link sets). */
export const filtersOf = (query: ListQuery): string =>
  paramsOfQuery({ ...DEFAULT_QUERY, ...pickFilters(query), view: DEFAULT_QUERY.view })

/**
 * A view's filters, remembered in this browser: a visit without a query gets back the filters last
 * used in its view; a link that names a view or a stage (the page's "back to its stage") gets
 * none, so that its merge request shows.
 */
export const LIST_MEMORY: QueryMemory<ListQuery> = {
  keyOf: (query) => memoryKeyOf(query.view),
  kept: (query) => filtersOf(query),
}

/** Whether GitLab's own controls (not the text, the view, the stage or the block) narrow the list. */
export const isNarrowed = (query: ListQuery): boolean =>
  DIMENSIONS.some((dimension) => query[dimension].length > 0) || !query.drafts || query.mainline

/** Whether any filter narrows the list: the controls, a filter I made, the text or a block. */
export const isFiltered = (query: ListQuery): boolean =>
  isNarrowed(query) || query.filter !== null || query.q.trim() !== "" || query.block !== null

/** Without GitLab's own controls: what a filter I just made from them now says. */
export const clearControls = (query: ListQuery): ListQuery => ({
  ...query,
  project: [],
  author: [],
  reviewer: [],
  assignee: [],
  labels: [],
  pipeline: [],
  drafts: true,
  mainline: false,
})

export const clearFilters = (query: ListQuery): ListQuery => ({
  ...clearControls(query),
  block: null,
  filter: null,
  q: "",
})

/**
 * "See all" from a workspace (`TargetLook.listPath`): the list narrowed to the projects of these
 * merge requests, as their references say (`team/api!42`), in the first fixed view that holds
 * them all; `null` when no reference names a project.
 */
export const listPathOf = (targets: ReadonlyArray<TargetSummary>): string | null => {
  const projects = [
    ...new Set(
      targets.flatMap((target) => {
        const ref = parseReference(target.label)
        return ref === null ? [] : [ref.project]
      }),
    ),
  ].sort()
  if (projects.length === 0) return null
  const view =
    VIEW_IDS.find((one) => targets.every((target) => target.views?.includes(one) === true)) ??
    DEFAULT_QUERY.view
  return `/merge-requests${paramsOfQuery({ ...DEFAULT_QUERY, view, project: projects })}`
}

/** A merge request as the catalog names it: the target of an action, a run, a badge. */
export const targetRefOf = (mr: Pick<MergeRequest, "id">): TargetRef => ({
  kind: MERGE_REQUEST_KIND,
  id: mr.id,
})

// ——— A merge request in the list ———

/** Its blocks then its stage, most urgent first: what the tabs, the filters and the rules read. */
export const stagesOfItem = (item: MergeRequestItem): ReadonlyArray<StageId> =>
  STAGE_IDS.filter((id) => id === item.stage || item.blocks.includes(id))

/** Whether it is at `stage`, as its stage or one of its blocks. */
const isAt = (item: MergeRequestItem, stage: string): boolean =>
  item.stage === stage || (item.blocks as ReadonlyArray<string>).includes(stage)

/** It goes into its project's default branch (unknown: not). */
export const isMainline = (mr: MergeRequest): boolean =>
  mr.defaultBranch !== null && mr.targetBranch === mr.defaultBranch

/** GitLab's title without its draft prefix: the "Draft" pill says it. */
export const withoutDraftPrefix = (title: string): string =>
  title.replace(/^\s*(\[draft\]|\(draft\)|draft:|draft\s+-|wip:|\[wip\])\s*/i, "")

/** `É` and `e` alike. */
const fold = (text: string): string => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")

/**
 * Whether a merge request passes the text filter: every word in its reference, title, source
 * branch, author's username or name, or number (`!42` too).
 */
export const matchesText = (item: MergeRequestItem, text: string): boolean => {
  const words = fold(text).split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const mr = item.mergeRequest
  const haystack = fold(
    `${referenceOf(mr)} ${mr.title} ${mr.sourceBranch} ${mr.author} ${mr.extras.author.name} ${mr.iid}`,
  )
  return words.every((word) => haystack.includes(word.replace(/^!/, "")))
}

/** The values of a merge request in each dimension of the controls. */
export const dimensionValuesOf = (
  item: MergeRequestItem,
): Readonly<Record<Dimension, ReadonlyArray<string>>> => {
  const mr = item.mergeRequest
  return {
    project: [mr.project],
    author: [mr.author],
    reviewer: mr.extras.reviewers.map((one) => one.username),
    assignee: mr.extras.assignees.map((one) => one.username),
    labels: mr.labels,
    pipeline: [mr.pipeline],
  }
}

/** Whether a merge request passes GitLab's own controls: one of the values of each, every label. */
export const keepOf =
  (query: ListQuery) =>
  (item: MergeRequestItem): boolean => {
    const mr = item.mergeRequest
    if (!query.drafts && mr.draft) return false
    if (query.mainline && !isMainline(mr)) return false
    const values = dimensionValuesOf(item)
    return DIMENSIONS.every((dimension) => {
      const wanted: ReadonlyArray<string> = query[dimension]
      if (wanted.length === 0) return true
      const has = values[dimension]
      return dimension === "labels"
        ? wanted.every((one) => has.includes(one))
        : wanted.some((one) => has.includes(one))
    })
  }

/** Whether a merge request passes every filter of the list but the stage, the block and mine. */
export const matchesQuery = (item: MergeRequestItem, query: ListQuery): boolean =>
  keepOf(query)(item) && matchesText(item, query.q)

const time = (iso: string): number => {
  const at = Date.parse(iso)
  return Number.isNaN(at) ? 0 : at
}

/** The lines it changes; one GitLab did not give the diff of comes last. */
const sizeOf = (item: MergeRequestItem): number => {
  const stats = item.mergeRequest.extras.diffStats
  return stats === null ? Number.POSITIVE_INFINITY : stats.additions + stats.deletions
}

/** The rows in the order of `sort`; ties by the latest activity. */
export const sortItems = (
  items: ReadonlyArray<MergeRequestItem>,
  sort: Sort,
): ReadonlyArray<MergeRequestItem> => {
  const updated = (item: MergeRequestItem) => time(item.mergeRequest.updatedAt)
  const created = (item: MergeRequestItem) => time(item.mergeRequest.createdAt)
  const recent = (a: MergeRequestItem, b: MergeRequestItem) => updated(b) - updated(a)
  const order = (a: MergeRequestItem, b: MergeRequestItem): number => {
    switch (sort) {
      case "stale":
        return updated(a) - updated(b)
      case "created":
        return created(b) - created(a)
      case "oldest":
        return created(a) - created(b)
      case "smallest": {
        const [x, y] = [sizeOf(a), sizeOf(b)]
        return x === y ? 0 : x < y ? -1 : 1
      }
      case "threads":
        return b.mergeRequest.unresolvedThreads - a.mergeRequest.unresolvedThreads
      case "title":
        return a.mergeRequest.title.localeCompare(b.mergeRequest.title)
      case "project":
        return a.mergeRequest.project.localeCompare(b.mergeRequest.project)
      case "updated":
        return recent(a, b)
    }
  }
  return [...items].sort((a, b) => order(a, b) || recent(a, b))
}

/** The views with their rows in the order of `sort`: the frame filters and counts them. */
export const sortedViews = (
  views: ReadonlyArray<MergeRequestView>,
  sort: Sort,
): ReadonlyArray<MergeRequestView> =>
  views.map((view) => ({ ...view, items: sortItems(view.items, sort) }))

/** The view `id`, else the first: an unknown view shows my merge requests. */
export const viewShown = (
  views: ReadonlyArray<MergeRequestView>,
  id: string,
): MergeRequestView | undefined => views.find((one) => one.view.id === id) ?? views[0]

/** The rows of the view and the stage shown. */
const rowsAt = (
  views: ReadonlyArray<MergeRequestView>,
  query: Pick<ListQuery, "view" | "stage">,
): ReadonlyArray<MergeRequestItem> =>
  (viewShown(views, query.view)?.items ?? []).filter(
    (item) => query.stage === null || isAt(item, query.stage),
  )

/** How many drafts "Hide drafts" hides in the view and the stage shown. */
export const draftCountOf = (
  views: ReadonlyArray<MergeRequestView>,
  query: Pick<ListQuery, "view" | "stage">,
): number => rowsAt(views, query).filter((item) => item.mergeRequest.draft).length

/** How many "Default branch" keeps in the view and the stage shown. */
export const mainlineCountOf = (
  views: ReadonlyArray<MergeRequestView>,
  query: Pick<ListQuery, "view" | "stage">,
): number => rowsAt(views, query).filter((item) => isMainline(item.mergeRequest)).length

/** An option of a control: a value, how many merge requests of the current stage have it. */
export interface FilterOption {
  readonly value: string
  readonly label: string
  readonly count: number
  /** For people: their name and picture. */
  readonly person?: { readonly name: string; readonly avatarUrl: string | null }
  /** For labels: GitLab's color. */
  readonly color?: string
}

/**
 * The options of each control: taken from every merge request of every view (a choice never
 * vanishes), counted in the current view and stage, the most frequent first.
 */
export const filterOptionsOf = (
  views: ReadonlyArray<MergeRequestView>,
  query: Pick<ListQuery, "view" | "stage">,
): Readonly<Record<Dimension, ReadonlyArray<FilterOption>>> => {
  const all = views.flatMap((view) => view.items)
  const current = (views.find((view) => view.view.id === query.view)?.items ?? []).filter(
    (item) => query.stage === null || isAt(item, query.stage),
  )
  const people = new Map<string, { readonly name: string; readonly avatarUrl: string | null }>()
  const colors = new Map<string, string>()
  for (const item of all) {
    const extras = item.mergeRequest.extras
    for (const one of [extras.author, ...extras.reviewers, ...extras.assignees]) {
      people.set(one.username, { name: one.name, avatarUrl: one.avatarUrl })
    }
    for (const label of extras.labels) colors.set(label.name, label.color)
  }
  const options = (dimension: Dimension): ReadonlyArray<FilterOption> => {
    const seen = new Set(all.flatMap((item) => dimensionValuesOf(item)[dimension]))
    seen.delete("")
    return [...seen]
      .map((value): FilterOption => {
        const count = current.filter((item) =>
          dimensionValuesOf(item)[dimension].includes(value),
        ).length
        const person =
          dimension === "author" || dimension === "reviewer" || dimension === "assignee"
            ? people.get(value)
            : undefined
        const color = dimension === "labels" ? colors.get(value) : undefined
        return {
          value,
          label: person?.name ?? value,
          count,
          ...(person === undefined ? {} : { person }),
          ...(color === undefined ? {} : { color }),
        }
      })
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  }
  return {
    project: options("project"),
    author: options("author"),
    reviewer: options("reviewer"),
    assignee: options("assignee"),
    labels: options("labels"),
    pipeline: [...options("pipeline")].sort(
      (a, b) =>
        b.count - a.count ||
        PIPELINE_STATUSES.indexOf(a.value as PipelineStatus) -
          PIPELINE_STATUSES.indexOf(b.value as PipelineStatus),
    ),
  }
}

/**
 * The labels a row shows: not the ready label (its stage says it) unless a control asks for it,
 * those the controls ask for first so that a row says why it matches; three at most, then the rest.
 */
export const shownLabelsOf = (
  labels: ReadonlyArray<LabelLook>,
  readyLabel: string,
  max = 3,
  wanted: ReadonlyArray<string> = [],
): { readonly shown: ReadonlyArray<LabelLook>; readonly rest: ReadonlyArray<LabelLook> } => {
  const asked = (one: LabelLook) => wanted.includes(one.name)
  const kept = labels
    .filter((one) => asked(one) || one.name.toLowerCase() !== readyLabel.toLowerCase())
    .toSorted((a, b) => Number(asked(b)) - Number(asked(a)))
  return { shown: kept.slice(0, max), rest: kept.slice(max) }
}

const REVIEW_ORDER: Readonly<Record<Reviewer["state"], number>> = {
  requested_changes: 0,
  unreviewed: 1,
  review_started: 1,
  reviewed: 1,
  unapproved: 1,
  approved: 2,
}

/** The reviewers in the order a person reads them: who holds it back first, who approved last. */
export const reviewersInOrder = (reviewers: ReadonlyArray<Reviewer>): ReadonlyArray<Reviewer> =>
  [...reviewers].sort((a, b) => REVIEW_ORDER[a.state] - REVIEW_ORDER[b.state])

// ——— The frame: views, stages, blocks and rows ———

/** A stage or a block of a view, with how many rows the filters leave there. */
export interface FrameStageModel {
  readonly info: StageInfo
  readonly count: number
}

/** A view of the views' column: its stages, its blocks, and "All". */
export interface FrameGroupModel {
  readonly view: ViewInfo
  /** The rows of the view the filters leave: the count of "All". */
  readonly all: number
  readonly stages: ReadonlyArray<FrameStageModel>
  /** Its blocks, counted in the whole view: places of their own beside its stages. */
  readonly blocks: ReadonlyArray<FrameStageModel>
}

export interface FrameModel {
  readonly groups: ReadonlyArray<FrameGroupModel>
  /** The view shown: the one asked for, else the first; `null` when there is none. */
  readonly view: MergeRequestView | null
  /** The stage shown, `null` for every stage (an unknown one shows every stage). */
  readonly stage: StageId | null
  /** The block shown, a place of its own; `null` for none (an unknown block shows none). */
  readonly block: StageId | null
  /** The filter I made that narrows every view, `null` for none (or one I no longer have). */
  readonly customFilter: string | null
  /** The rule of the stage or block shown, for the line under the controls. */
  readonly rule: Text | null
  /** The empty sentence of the stage or block shown. */
  readonly empty: Text | null
  /** The rows to draw, after the place and every filter. */
  readonly rows: ReadonlyArray<MergeRequestItem>
  /**
   * For the shown cap: the rows of the place, the rows the filters leave. A view shows every
   * synced merge request it keeps: there is no total beyond them.
   */
  readonly loaded: number
  readonly matching: number | null
}

/**
 * What the list shows, from the views (sorted already) and the query: the views' column with its
 * counts, the place shown, the rows the filters leave and what the shown cap says. A block is a
 * place of its view, as a stage is: chosen, it shows every row of the view that it holds.
 */
export const frameModel = ({
  views,
  stages,
  filters,
  query,
}: {
  readonly views: ReadonlyArray<MergeRequestView>
  readonly stages: ReadonlyArray<StageInfo>
  /** The ids of the filters I made. */
  readonly filters: ReadonlyArray<string>
  readonly query: ListQuery
}): FrameModel => {
  const applied = query.filter !== null && filters.includes(query.filter) ? query.filter : null
  const infoOf = (id: string) => stages.find((one) => one.id === id)
  const isBlock = (id: string) => infoOf(id)?.block === true
  const page = viewShown(views, query.view)
  const items = page?.items ?? []
  const texted = query.q.trim() !== ""
  const keep = keepOf(query)
  // Every filter but the place: what each place counts.
  const passes = (item: MergeRequestItem) =>
    (applied === null || item.filters.includes(applied)) &&
    keep(item) &&
    (!texted || matchesText(item, query.q))
  const blockIds = (page?.view.stages ?? []).filter(isBlock)
  const block =
    query.block !== null && blockIds.includes(query.block as StageId)
      ? (query.block as StageId)
      : null
  const placeOf = (view: MergeRequestView, id: StageId, count: number) => {
    const info = infoOf(id)
    // A view I made shows only the places its rows are at, and the one chosen.
    const shown =
      !view.view.custom || count > 0 || (view === page && (id === query.stage || id === block))
    return info === undefined || !shown ? [] : [{ info, count }]
  }
  const groups = views.map((view): FrameGroupModel => {
    const passing = view.items.filter(passes)
    return {
      view: view.view,
      all: passing.length,
      stages: view.view.stages
        .filter((id) => !isBlock(id))
        .flatMap((id) => placeOf(view, id, passing.filter((item) => item.stage === id).length)),
      blocks: view.view.stages
        .filter(isBlock)
        .flatMap((id) =>
          placeOf(view, id, passing.filter((item) => item.blocks.includes(id)).length),
        ),
    }
  })
  const ids = page?.view.stages ?? []
  const stage =
    block === null && query.stage !== null && ids.includes(query.stage as StageId)
      ? isBlock(query.stage)
        ? null
        : (query.stage as StageId)
      : null
  const atPlace = items.filter((item) =>
    block !== null ? item.blocks.includes(block) : stage === null || item.stage === stage,
  )
  const rows = atPlace.filter(passes)
  const filtered = texted || isNarrowed(query) || applied !== null
  const told = block ?? stage
  const info = told === null ? undefined : infoOf(told)
  return {
    groups,
    view: page ?? null,
    stage,
    block,
    customFilter: applied,
    rule: info?.rule ?? null,
    empty: info?.empty ?? null,
    rows,
    loaded: atPlace.length,
    matching: filtered ? rows.length : null,
  }
}

// ——— The sidebar's badge ———

/**
 * How many of my merge requests and of those I review need me (a stage or a block that waits for
 * me), each once: the sidebar's badge. Others' merge requests, which only my views show, never.
 */
export const attentionCount = (
  views: ReadonlyArray<MergeRequestView>,
  stages: ReadonlyArray<StageInfo>,
): number => {
  const waiting = new Set(stages.filter((one) => one.attention).map((one) => one.id))
  const found = new Set<string>()
  for (const view of views) {
    if (view.view.custom) continue
    for (const item of view.items) {
      if (stagesOfItem(item).some((id) => waiting.has(id))) found.add(item.mergeRequest.id)
    }
  }
  return found.size
}

/**
 * What the sidebar's badge shows: "unreadable" while the reads of my merge requests fail,
 * whatever an earlier read counted; else how many need me, nothing when none does or before a
 * read.
 */
export const badgeStateOf = (
  failing: boolean,
  ready: {
    readonly views: ReadonlyArray<MergeRequestView>
    readonly stages: ReadonlyArray<StageInfo>
  } | null,
): { readonly _tag: "Unreadable" } | { readonly _tag: "Count"; readonly count: number } | null => {
  if (failing) return { _tag: "Unreadable" }
  const count = ready === null ? 0 : attentionCount(ready.views, ready.stages)
  return count === 0 ? null : { _tag: "Count", count }
}

// ——— What comes next ———

/** The sentence of what comes next for a merge request, from its most urgent stage. */
export type NextStep =
  | { readonly key: "next.threads"; readonly count: number }
  | { readonly key: "next.inProgress"; readonly label: string }
  | {
      readonly key:
        | "next.conflicts"
        | "next.pipelineFailed"
        | "next.ready"
        | "next.awaitingReview"
        | "next.inReview"
        | "next.toReview"
        | "next.reviewing"
        | "next.approved"
    }

export const nextStepOf = (
  item: Pick<MergeRequestItem, "mergeRequest" | "stage" | "blocks">,
  readyLabel: string,
): NextStep | null => {
  const [first] = STAGE_IDS.filter((id) => id === item.stage || item.blocks.includes(id))
  switch (first) {
    case "threads":
      return { key: "next.threads", count: item.mergeRequest.unresolvedThreads }
    case "inProgress":
      return { key: "next.inProgress", label: readyLabel }
    case undefined:
      return null
    default:
      return { key: `next.${first}` }
  }
}

/** The tone of the sentence of what comes next, as its stage's. */
export const nextToneOf = (step: NextStep): "danger" | "waiting" | "success" | "neutral" => {
  switch (step.key) {
    case "next.conflicts":
    case "next.pipelineFailed":
      return "danger"
    case "next.threads":
    case "next.inReview":
    case "next.toReview":
      return "waiting"
    case "next.ready":
    case "next.approved":
      return "success"
    default:
      return "neutral"
  }
}

/** The tone of a pipeline's status. */
export const pipelineToneOf = (
  status: PipelineStatus,
): "neutral" | "working" | "waiting" | "success" | "danger" => {
  switch (status) {
    case "success":
      return "success"
    case "failed":
      return "danger"
    case "running":
      return "working"
    case "pending":
    case "manual":
      return "waiting"
    default:
      return "neutral"
  }
}

// ——— How the reads go ———

/** The data sources the list reads: the synced merge requests, which every view filters. */
const LIST_SOURCES: ReadonlyArray<string> = ["synced"]

/** The instances of the plugin's sources that the list reads, among every plugin's. */
export const listSourcesOf = (
  all: ReadonlyArray<DataSourceStatus>,
): ReadonlyArray<DataSourceStatus> =>
  all.filter((one) => one.owner === PLUGIN_ID && LIST_SOURCES.includes(one.source))

/** Where the reads of the list stand, all its sources at once. */
export interface SyncSummary {
  readonly state: DataSourceStatus["state"]
  /** The oldest of their last good reads: "Synced 2 min ago" is never kinder than it is. */
  readonly readAt: number | null
  readonly failingSince: number | null
  /** Why the first failing or limited one is. */
  readonly message: Text | null
  /** When the first of the sources GitLab limits is read again, in `limited`. */
  readonly nextAt: number | null
}

/**
 * The reads of the list in one status: failing when one fails, reading when one reads, limited
 * when GitLab limits one (not a failure), idle until one read; `null` before any source is opened.
 */
export const syncSummaryOf = (statuses: ReadonlyArray<DataSourceStatus>): SyncSummary | null => {
  if (statuses.length === 0) return null
  const oldest = (values: ReadonlyArray<number | null>) => {
    const known = values.filter((one): one is number => one !== null)
    return known.length === 0 ? null : Math.min(...known)
  }
  const readAt = oldest(statuses.map((one) => one.readAt))
  const failing = statuses.filter((one) => one.state === "failing")
  if (failing.length > 0) {
    return {
      state: "failing",
      readAt,
      failingSince: oldest(failing.map((one) => one.failingSince)),
      message: failing[0]?.message ?? null,
      nextAt: null,
    }
  }
  const limited = statuses.filter((one) => one.state === "limited")
  if (limited.length > 0 && !statuses.some((one) => one.state === "reading")) {
    return {
      state: "limited",
      readAt,
      failingSince: null,
      message: limited[0]?.message ?? null,
      nextAt: oldest(limited.map((one) => one.nextAt)),
    }
  }
  const state = statuses.some((one) => one.state === "reading")
    ? "reading"
    : statuses.every((one) => one.state === "idle")
      ? "idle"
      : "ok"
  return { state, readAt, failingSince: null, message: null, nextAt: null }
}

/** Whether a read failed because the service did not answer (not a refusal, which says why). */
export const isUnreachable = (status: Pick<DataSourceStatus, "message">): boolean =>
  status.message !== null &&
  "key" in status.message &&
  (status.message.key === "core.connections.read.unreachable" ||
    status.message.key === "core.connections.read.limited")

/** Whether the rows of a view come from a read: this run's, or the last one the store kept. */
export const viewRead = (view: MergeRequestView): boolean =>
  view.items.length > 0 || (view.status !== null && view.status.readAt !== null)

/** Whether a source's last read failed or GitLab limits it: nothing came, and it says why. */
export const isNotRead = (status: Pick<DataSourceStatus, "state"> | null): boolean =>
  status !== null && (status.state === "failing" || status.state === "limited")

/**
 * What a view shows for its reads: its rows once a read gave them (a banner says when a later one
 * fails); before, rows to come while the first read runs, and an error once it failed. Never an
 * empty list GitLab did not give.
 */
export const viewPhaseOf = (view: MergeRequestView): "rows" | "loading" | "error" =>
  viewRead(view) ? "rows" : isNotRead(view.status) ? "error" : "loading"

/**
 * What the page shows: the list once any view was read; before, the first view's phase (my merge
 * requests): rows to come, or why they could not be read.
 */
export const listPhaseOf = (
  views: ReadonlyArray<MergeRequestView>,
): "rows" | "loading" | "error" => {
  if (views.some(viewRead)) return "rows"
  const [first] = views
  return first === undefined ? "loading" : viewPhaseOf(first)
}
