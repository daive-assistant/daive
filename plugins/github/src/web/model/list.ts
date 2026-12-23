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
  CHECKS_STATUSES,
  type ChecksStatus,
  type LabelLook,
  PLUGIN_ID,
  PULL_REQUEST_KIND,
  type PullRequest,
  type PullRequestItem,
  type PullRequestView,
  type Reviewer,
  STAGE_IDS,
  type StageId,
  type StageInfo,
  VIEW_IDS,
  type ViewInfo,
} from "../../shared/model.ts"
import { isReady, whyNotReady } from "../../shared/ready.ts"
import { parseReference, referenceOf } from "../../shared/reference.ts"

/**
 * What the list of pull requests shows, from the views the server sends and the route's query:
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
  "repository",
] as const
export type Sort = (typeof SORTS)[number]

/** The dimensions GitHub's own controls narrow on, several values each. */
export const DIMENSIONS = [
  "repository",
  "author",
  "reviewer",
  "assignee",
  "labels",
  "checks",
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
  readonly repository: ReadonlyArray<string>
  readonly author: ReadonlyArray<string>
  readonly reviewer: ReadonlyArray<string>
  readonly assignee: ReadonlyArray<string>
  /** Every one must be on the pull request. */
  readonly labels: ReadonlyArray<string>
  readonly checks: ReadonlyArray<ChecksStatus>
  /** Drafts shown; `drafts=0` hides them. */
  readonly drafts: boolean
  /** Only those into their repository's default branch: `mainline=1`. */
  readonly mainline: boolean
  readonly sort: Sort
}

export const DEFAULT_QUERY: ListQuery = {
  view: "mine",
  stage: null,
  block: null,
  filter: null,
  q: "",
  repository: [],
  author: [],
  reviewer: [],
  assignee: [],
  labels: [],
  checks: [],
  drafts: true,
  mainline: false,
  sort: "updated",
}

/** A fixed view, or one I made (`v1`, as the server names them); else my pull requests. */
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
  repository: listParam(params, "repo"),
  author: listParam(params, "author"),
  reviewer: listParam(params, "reviewer"),
  assignee: listParam(params, "assignee"),
  labels: listParam(params, "labels"),
  checks: listParam(params, "checks").filter((one): one is ChecksStatus =>
    (CHECKS_STATUSES as ReadonlyArray<string>).includes(one),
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
      repo: query.repository,
      author: query.author,
      reviewer: query.reviewer,
      assignee: query.assignee,
      labels: query.labels,
      checks: query.checks,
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
  repository: query.repository,
  author: query.author,
  reviewer: query.reviewer,
  assignee: query.assignee,
  labels: query.labels,
  checks: query.checks,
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
 * none, so that its pull request shows.
 */
export const LIST_MEMORY: QueryMemory<ListQuery> = {
  keyOf: (query) => memoryKeyOf(query.view),
  kept: (query) => filtersOf(query),
}

/** Whether GitHub's own controls (not the text, the view, the stage or the block) narrow the list. */
export const isNarrowed = (query: ListQuery): boolean =>
  DIMENSIONS.some((dimension) => query[dimension].length > 0) || !query.drafts || query.mainline

/** Whether any filter narrows the list: the controls, a filter I made, the text or a block. */
export const isFiltered = (query: ListQuery): boolean =>
  isNarrowed(query) || query.filter !== null || query.q.trim() !== "" || query.block !== null

/** Without GitHub's own controls: what a filter I just made from them now says. */
export const clearControls = (query: ListQuery): ListQuery => ({
  ...query,
  repository: [],
  author: [],
  reviewer: [],
  assignee: [],
  labels: [],
  checks: [],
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
 * "See all" from a workspace (`TargetLook.listPath`): the list narrowed to the repositories of these
 * pull requests, as their references say (`acme/api#42`), in the first fixed view that holds
 * them all; `null` when no reference names a repository.
 */
export const listPathOf = (targets: ReadonlyArray<TargetSummary>): string | null => {
  const repositories = [
    ...new Set(
      targets.flatMap((target) => {
        const ref = parseReference(target.label)
        return ref === null ? [] : [ref.repository]
      }),
    ),
  ].sort()
  if (repositories.length === 0) return null
  const view =
    VIEW_IDS.find((one) => targets.every((target) => target.views?.includes(one) === true)) ??
    DEFAULT_QUERY.view
  return `/pull-requests${paramsOfQuery({ ...DEFAULT_QUERY, view, repository: repositories })}`
}

/** A pull request as the catalog names it: the target of an action, a run, a badge. */
export const targetRefOf = (pr: Pick<PullRequest, "id">): TargetRef => ({
  kind: PULL_REQUEST_KIND,
  id: pr.id,
})

// ——— A pull request in the list ———

/** Its blocks then its stage, most urgent first: what the tabs, the filters and the rules read. */
export const stagesOfItem = (item: PullRequestItem): ReadonlyArray<StageId> =>
  STAGE_IDS.filter((id) => id === item.stage || item.blocks.includes(id))

/** Whether it is at `stage`, as its stage or one of its blocks. */
const isAt = (item: PullRequestItem, stage: string): boolean =>
  item.stage === stage || (item.blocks as ReadonlyArray<string>).includes(stage)

/** It goes into its repository's default branch (unknown: not). */
export const isMainline = (pr: PullRequest): boolean =>
  pr.defaultBranch !== null && pr.targetBranch === pr.defaultBranch

/** `É` and `e` alike. */
export const fold = (text: string): string =>
  text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")

/**
 * Whether a pull request passes the text filter: every word in its reference, title, source
 * branch, author's username or name, or number (`#42` too).
 */
export const matchesText = (item: PullRequestItem, text: string): boolean => {
  const words = fold(text).split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const pr = item.pullRequest
  const haystack = fold(
    `${referenceOf(pr)} ${pr.title} ${pr.sourceBranch} ${pr.author} ${pr.extras.author.name} ${pr.number}`,
  )
  return words.every((word) => haystack.includes(word.replace(/^#/, "")))
}

/** The values of a pull request in each dimension of the controls. */
export const dimensionValuesOf = (
  item: PullRequestItem,
): Readonly<Record<Dimension, ReadonlyArray<string>>> => {
  const pr = item.pullRequest
  return {
    repository: [pr.repository],
    author: [pr.author],
    reviewer: pr.extras.reviewers.map((one) => one.username),
    assignee: pr.extras.assignees.map((one) => one.username),
    labels: pr.labels,
    checks: [pr.checks],
  }
}

/** Whether a pull request passes GitHub's own controls: one of the values of each, every label. */
export const keepOf =
  (query: ListQuery) =>
  (item: PullRequestItem): boolean => {
    const pr = item.pullRequest
    if (!query.drafts && pr.draft) return false
    if (query.mainline && !isMainline(pr)) return false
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

/** Whether a pull request passes every filter of the list but the stage, the block and mine. */
export const matchesQuery = (item: PullRequestItem, query: ListQuery): boolean =>
  keepOf(query)(item) && matchesText(item, query.q)

const time = (iso: string): number => {
  const at = Date.parse(iso)
  return Number.isNaN(at) ? 0 : at
}

/** The lines it changes. */
const sizeOf = (item: PullRequestItem): number => {
  const { additions, deletions } = item.pullRequest.extras.diffStats
  return additions + deletions
}

/** The rows in the order of `sort`; ties by the latest activity. */
export const sortItems = (
  items: ReadonlyArray<PullRequestItem>,
  sort: Sort,
): ReadonlyArray<PullRequestItem> => {
  const updated = (item: PullRequestItem) => time(item.pullRequest.updatedAt)
  const created = (item: PullRequestItem) => time(item.pullRequest.createdAt)
  const recent = (a: PullRequestItem, b: PullRequestItem) => updated(b) - updated(a)
  const order = (a: PullRequestItem, b: PullRequestItem): number => {
    switch (sort) {
      case "stale":
        return updated(a) - updated(b)
      case "created":
        return created(b) - created(a)
      case "oldest":
        return created(a) - created(b)
      case "smallest":
        return sizeOf(a) - sizeOf(b)
      case "threads":
        return b.pullRequest.unresolvedThreads - a.pullRequest.unresolvedThreads
      case "title":
        return a.pullRequest.title.localeCompare(b.pullRequest.title)
      case "repository":
        return a.pullRequest.repository.localeCompare(b.pullRequest.repository)
      case "updated":
        return recent(a, b)
    }
  }
  return [...items].sort((a, b) => order(a, b) || recent(a, b))
}

/** The views with their rows in the order of `sort`: the frame filters and counts them. */
export const sortedViews = (
  views: ReadonlyArray<PullRequestView>,
  sort: Sort,
): ReadonlyArray<PullRequestView> =>
  views.map((view) => ({ ...view, items: sortItems(view.items, sort) }))

/** The view `id`, else the first: an unknown view shows my pull requests. */
export const viewShown = (
  views: ReadonlyArray<PullRequestView>,
  id: string,
): PullRequestView | undefined => views.find((one) => one.view.id === id) ?? views[0]

/** The rows of the view and the stage shown. */
const rowsAt = (
  views: ReadonlyArray<PullRequestView>,
  query: Pick<ListQuery, "view" | "stage">,
): ReadonlyArray<PullRequestItem> =>
  (viewShown(views, query.view)?.items ?? []).filter(
    (item) => query.stage === null || isAt(item, query.stage),
  )

/** How many drafts "Hide drafts" hides in the view and the stage shown. */
export const draftCountOf = (
  views: ReadonlyArray<PullRequestView>,
  query: Pick<ListQuery, "view" | "stage">,
): number => rowsAt(views, query).filter((item) => item.pullRequest.draft).length

/** How many "Default branch" keeps in the view and the stage shown. */
export const mainlineCountOf = (
  views: ReadonlyArray<PullRequestView>,
  query: Pick<ListQuery, "view" | "stage">,
): number => rowsAt(views, query).filter((item) => isMainline(item.pullRequest)).length

/** An option of a control: a value, how many pull requests of the current stage have it. */
export interface FilterOption {
  readonly value: string
  readonly label: string
  readonly count: number
  /** For people: their name and picture. */
  readonly person?: { readonly name: string; readonly avatarUrl: string | null }
  /** For labels: GitHub's color. */
  readonly color?: string
}

/**
 * The options of each control: taken from every pull request of every view (a choice never
 * vanishes), counted in the current view and stage, the most frequent first.
 */
export const filterOptionsOf = (
  views: ReadonlyArray<PullRequestView>,
  query: Pick<ListQuery, "view" | "stage">,
): Readonly<Record<Dimension, ReadonlyArray<FilterOption>>> => {
  const all = views.flatMap((view) => view.items)
  const current = (views.find((view) => view.view.id === query.view)?.items ?? []).filter(
    (item) => query.stage === null || isAt(item, query.stage),
  )
  const people = new Map<string, { readonly name: string; readonly avatarUrl: string | null }>()
  const colors = new Map<string, string>()
  for (const item of all) {
    const extras = item.pullRequest.extras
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
    repository: options("repository"),
    author: options("author"),
    reviewer: options("reviewer"),
    assignee: options("assignee"),
    labels: options("labels"),
    checks: [...options("checks")].sort(
      (a, b) =>
        b.count - a.count ||
        CHECKS_STATUSES.indexOf(a.value as ChecksStatus) -
          CHECKS_STATUSES.indexOf(b.value as ChecksStatus),
    ),
  }
}

/**
 * The labels a row shows: those the controls ask for first, so that a row says why it matches;
 * three at most, then the rest.
 */
export const shownLabelsOf = (
  labels: ReadonlyArray<LabelLook>,
  max = 3,
  wanted: ReadonlyArray<string> = [],
): { readonly shown: ReadonlyArray<LabelLook>; readonly rest: ReadonlyArray<LabelLook> } => {
  const asked = (one: LabelLook) => Number(wanted.includes(one.name))
  const kept = labels.toSorted((a, b) => asked(b) - asked(a))
  return { shown: kept.slice(0, max), rest: kept.slice(max) }
}

const REVIEW_ORDER: Readonly<Record<Reviewer["state"], number>> = {
  requested_changes: 0,
  awaited: 1,
  commented: 2,
  dismissed: 2,
  approved: 3,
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
  readonly view: PullRequestView | null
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
  readonly rows: ReadonlyArray<PullRequestItem>
  /**
   * For the shown cap: the rows of the place, the rows the filters leave. A view shows every
   * synced pull request it keeps: there is no total beyond them.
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
  readonly views: ReadonlyArray<PullRequestView>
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
  const passes = (item: PullRequestItem) =>
    (applied === null || item.filters.includes(applied)) &&
    keep(item) &&
    (!texted || matchesText(item, query.q))
  const blockIds = (page?.view.stages ?? []).filter(isBlock)
  const block =
    query.block !== null && blockIds.includes(query.block as StageId)
      ? (query.block as StageId)
      : null
  const placeOf = (view: PullRequestView, id: StageId, count: number) => {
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
 * How many of my pull requests and of those I review need me (a stage or a block that waits for
 * me), each once: the sidebar's badge. Others' pull requests, which only my views show, never.
 */
export const attentionCount = (
  views: ReadonlyArray<PullRequestView>,
  stages: ReadonlyArray<StageInfo>,
): number => {
  const waiting = new Set(stages.filter((one) => one.attention).map((one) => one.id))
  const found = new Set<string>()
  for (const view of views) {
    if (view.view.custom) continue
    for (const item of view.items) {
      if (stagesOfItem(item).some((id) => waiting.has(id))) found.add(item.pullRequest.id)
    }
  }
  return found.size
}

/**
 * What the sidebar's badge shows: "unreadable" while the reads of my pull requests fail,
 * whatever an earlier read counted; else how many need me, nothing when none does or before a
 * read.
 */
export const badgeStateOf = (
  failing: boolean,
  ready: {
    readonly views: ReadonlyArray<PullRequestView>
    readonly stages: ReadonlyArray<StageInfo>
  } | null,
): { readonly _tag: "Unreadable" } | { readonly _tag: "Count"; readonly count: number } | null => {
  if (failing) return { _tag: "Unreadable" }
  const count = ready === null ? 0 : attentionCount(ready.views, ready.stages)
  return count === 0 ? null : { _tag: "Count", count }
}

// ——— What comes next ———

/**
 * What a row says after its reference: for one I review, what is awaited; for any other, why it is
 * not ready to merge (`shared/ready.ts`, as its page and Claude's read say it), or that it is.
 */
export type NextStep =
  | { readonly _tag: "Review"; readonly stage: "toReview" | "reviewing" | "approved" }
  | { readonly _tag: "Ready" }
  | { readonly _tag: "NotReady"; readonly reasons: ReadonlyArray<Text> }

export const nextStepOf = ({
  pullRequest,
  stage,
}: Pick<PullRequestItem, "pullRequest" | "stage">): NextStep => {
  if (stage === "toReview" || stage === "reviewing" || stage === "approved") {
    return { _tag: "Review", stage }
  }
  return isReady(pullRequest)
    ? { _tag: "Ready" }
    : { _tag: "NotReady", reasons: whyNotReady(pullRequest) }
}

/** The tone of the sentence of what comes next: a row's most urgent block, or its stage. */
export const nextToneOf = (
  item: Pick<PullRequestItem, "stage" | "blocks">,
): "danger" | "waiting" | "success" | "neutral" => {
  if (item.blocks.includes("conflicts") || item.blocks.includes("checksFailed")) return "danger"
  if (item.blocks.length > 0 || item.stage === "toReview") return "waiting"
  return item.stage === "ready" || item.stage === "approved" ? "success" : "neutral"
}

// ——— How the reads go ———

/** Where the reads of the list stand, all its sources at once. */
export interface SyncSummary {
  readonly state: DataSourceStatus["state"]
  /** The oldest of their last good reads: "Synced 2 min ago" is never kinder than it is. */
  readonly readAt: number | null
  readonly failingSince: number | null
  /** Why the first failing or limited one is. */
  readonly message: Text | null
  /** When the first of the sources GitHub limits is read again, in `limited`. */
  readonly nextAt: number | null
}

/**
 * The reads of the list in one status: failing when one fails, reading when one reads, limited
 * when GitHub limits one (not a failure), idle until one read; `null` before any source is opened.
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
export const viewRead = (view: PullRequestView): boolean =>
  view.items.length > 0 || (view.status !== null && view.status.readAt !== null)

/** Whether a source's last read failed or GitHub limits it: nothing came, and it says why. */
export const isNotRead = (status: Pick<DataSourceStatus, "state"> | null): boolean =>
  status !== null && (status.state === "failing" || status.state === "limited")

/**
 * What a view shows for its reads: its rows once a read gave them (a banner says when a later one
 * fails); before, rows to come while the first read runs, and an error once it failed. Never an
 * empty list GitHub did not give.
 */
export const viewPhaseOf = (view: PullRequestView): "rows" | "loading" | "error" =>
  viewRead(view) ? "rows" : isNotRead(view.status) ? "error" : "loading"

/**
 * What the page shows: the list once any view was read; before, the first view's phase (my pull
 * requests): rows to come, or why they could not be read.
 */
export const listPhaseOf = (
  views: ReadonlyArray<PullRequestView>,
): "rows" | "loading" | "error" => {
  if (views.some(viewRead)) return "rows"
  const [first] = views
  return first === undefined ? "loading" : viewPhaseOf(first)
}
