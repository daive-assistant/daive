import type { DataSourceStatus, TargetSummary } from "@daive/sdk/contracts"
import { restoredQuery } from "@daive/sdk/web"
import { describe, expect, it } from "vitest"
import { parseFilter } from "../../shared/filter.ts"
import type {
  LabelLook,
  MergeRequest,
  MergeRequestExtras,
  MergeRequestItem,
  MergeRequestView,
  Reviewer,
  StageId,
  StageInfo,
  ViewInfo,
} from "../../shared/model.ts"
import { STAGE_IDS } from "../../shared/model.ts"
import {
  attentionCount,
  badgeStateOf,
  clearFilters,
  DEFAULT_QUERY,
  filterOptionsOf,
  filtersOf,
  frameModel,
  isFiltered,
  isMainline,
  isNarrowed,
  isUnreachable,
  keepOf,
  LIST_CODEC,
  LIST_MEMORY,
  listPathOf,
  listPhaseOf,
  listSourcesOf,
  mainlineCountOf,
  matchesQuery,
  matchesText,
  nextStepOf,
  nextToneOf,
  paramsOfQuery,
  pipelineToneOf,
  queryOfParams,
  reviewersInOrder,
  shownLabelsOf,
  sortedViews,
  sortItems,
  stagesOfItem,
  syncSummaryOf,
  targetRefOf,
  viewPhaseOf,
  withoutDraftPrefix,
} from "./list.ts"
import { filterOfQuery, filterPreviewOf, previewCount } from "./views.ts"

// Made-up people and projects.
const person = (username: string, name = username) => ({ username, name, avatarUrl: null })

const extras = (more: Partial<MergeRequestExtras> = {}): MergeRequestExtras => ({
  author: person("camille", "Camille Martin"),
  reviewers: [],
  assignees: [],
  labels: [],
  changesCount: 3,
  changesMore: false,
  diffStats: null,
  userNotesCount: 0,
  createdAt: "2026-11-20T10:00:00Z",
  ...more,
})

const mergeRequest = (iid: number, more: Partial<MergeRequest> = {}): MergeRequest => ({
  id: `gid-${iid}`,
  iid,
  project: "team/api",
  projectId: 1,
  title: `Merge request ${iid}`,
  url: `https://gitlab.example.test/team/api/-/merge_requests/${iid}`,
  state: "opened",
  sourceBranch: `branch-${iid}`,
  targetBranch: "main",
  defaultBranch: "main",
  author: "camille",
  authorName: "Camille Martin",
  labels: [],
  draft: false,
  hasConflicts: false,
  mergeStatus: "mergeable",
  pipeline: "success",
  pipelineUrl: null,
  approved: false,
  approvedByMe: false,
  approvedBy: [],
  approvalsRequired: 1,
  reviewers: [],
  resolvableThreads: 0,
  unresolvedThreads: 0,
  humanThread: false,
  othersThreads: 0,
  myOpenThread: false,
  role: "mine",
  createdAt: "2026-11-20T10:00:00Z",
  updatedAt: "2026-12-01T10:00:00Z",
  extras: extras(),
  ...more,
})

const item = (
  iid: number,
  more: Partial<MergeRequest> = {},
  stage: StageId = "inProgress",
  blocks: ReadonlyArray<StageId> = [],
  filters: ReadonlyArray<string> = [],
): MergeRequestItem => ({
  mergeRequest: mergeRequest(iid, more),
  stage,
  blocks,
  filters,
  fetchedAt: 0,
})

const BLOCKS: ReadonlyArray<StageId> = ["conflicts", "pipelineFailed", "threads"]
const ATTENTION: ReadonlyArray<StageId> = [
  "conflicts",
  "pipelineFailed",
  "threads",
  "ready",
  "toReview",
]

const STAGES: ReadonlyArray<StageInfo> = STAGE_IDS.map((id) => ({
  id,
  label: { literal: id },
  rule: { literal: `rule of ${id}` },
  tone: "neutral",
  attention: ATTENTION.includes(id),
  empty: { literal: `nothing ${id}` },
  block: BLOCKS.includes(id),
}))

const VIEWS_INFO: Readonly<Record<"mine" | "toReview", ViewInfo>> = {
  mine: {
    id: "mine",
    label: { literal: "Mine" },
    stages: [
      "conflicts",
      "pipelineFailed",
      "threads",
      "ready",
      "inProgress",
      "awaitingReview",
      "inReview",
    ],
    custom: false,
  },
  toReview: {
    id: "toReview",
    label: { literal: "To review" },
    stages: ["toReview", "reviewing", "approved"],
    custom: false,
  },
}

const view = (
  info: ViewInfo | "mine" | "toReview",
  items: ReadonlyArray<MergeRequestItem>,
  more: Partial<MergeRequestView> = {},
): MergeRequestView => ({
  view: typeof info === "string" ? VIEWS_INFO[info] : info,
  items,
  status: null,
  ...more,
})

const status = (more: Partial<DataSourceStatus> = {}): DataSourceStatus => ({
  id: "gitlab.synced:all",
  owner: "gitlab",
  source: "synced",
  key: "all",
  label: { literal: "Synced merge requests" },
  state: "ok",
  readAt: 1_000,
  failingSince: null,
  message: null,
  nextAt: 2_000,
  rows: 3,
  ...more,
})

describe("the list's query", () => {
  it("reads the route's query, and writes only what differs from the defaults", () => {
    expect(queryOfParams(new URLSearchParams())).toEqual(DEFAULT_QUERY)
    const query = queryOfParams(
      new URLSearchParams(
        "view=toReview&stage=ready&block=conflicts&q=login&pipeline=failed,success&reviewer=bob,alice&labels=RFR&drafts=0&sort=oldest",
      ),
    )
    expect(query).toMatchObject({
      view: "toReview",
      stage: "ready",
      block: "conflicts",
      q: "login",
      pipeline: ["failed", "success"],
      reviewer: ["bob", "alice"],
      labels: ["RFR"],
      drafts: false,
      sort: "oldest",
    })
    expect(paramsOfQuery(DEFAULT_QUERY)).toBe("")
    // Commas stay readable in the address.
    expect(paramsOfQuery(query)).toContain("reviewer=bob,alice")
    expect(queryOfParams(new URLSearchParams(paramsOfQuery(query).slice(1)))).toEqual(query)
  })

  it("drops empty and repeated values of a list", () => {
    expect(queryOfParams(new URLSearchParams("author=bob,,bob, zoe")).author).toEqual([
      "bob",
      "zoe",
    ])
  })

  it("remembers a view's filters, never its stage, and gives them back to a bare visit", () => {
    const query = {
      ...DEFAULT_QUERY,
      view: "toReview",
      stage: "approved",
      block: "conflicts",
      author: ["bob"],
      sort: "threads" as const,
    }
    const kept = filtersOf(query)
    expect(kept).toBe("?author=bob&sort=threads")
    expect(LIST_MEMORY.keyOf(query)).toBe("daive.gitlab.list.toReview")
    const stored = (key: string) => (key === LIST_MEMORY.keyOf(DEFAULT_QUERY) ? kept : null)
    expect(restoredQuery(LIST_CODEC, new URLSearchParams(), LIST_MEMORY, stored)).toEqual({
      ...DEFAULT_QUERY,
      author: ["bob"],
      sort: "threads",
    })
    // A link that names its view or stage shows it as it is.
    expect(
      restoredQuery(LIST_CODEC, new URLSearchParams("stage=ready"), LIST_MEMORY, stored),
    ).toEqual({ ...DEFAULT_QUERY, stage: "ready" })
    expect(restoredQuery(LIST_CODEC, new URLSearchParams(), LIST_MEMORY, () => null)).toEqual(
      DEFAULT_QUERY,
    )
  })

  it("ignores what it does not know, and keeps a view I made", () => {
    const query = queryOfParams(new URLSearchParams("view=all&pipeline=green,failed&sort=size"))
    expect(query.view).toBe("mine")
    expect(query.pipeline).toEqual(["failed"])
    expect(query.sort).toBe("updated")
    expect(queryOfParams(new URLSearchParams("view=v3")).view).toBe("v3")
  })

  it("says when GitLab's controls narrow the list, and clears them without the view or sort", () => {
    expect(isFiltered(DEFAULT_QUERY)).toBe(false)
    expect(isNarrowed({ ...DEFAULT_QUERY, q: "x", block: "conflicts" })).toBe(false)
    expect(isFiltered({ ...DEFAULT_QUERY, block: "conflicts" })).toBe(true)
    const filtered = {
      ...DEFAULT_QUERY,
      view: "toReview",
      author: ["bob"],
      drafts: false,
      sort: "title" as const,
    }
    expect(isNarrowed(filtered)).toBe(true)
    expect(clearFilters(filtered)).toEqual({ ...DEFAULT_QUERY, view: "toReview", sort: "title" })
  })

  it("keeps Default branch in the address and in the view's memory", () => {
    const query = queryOfParams(new URLSearchParams("mainline=1"))
    expect(query).toEqual({ ...DEFAULT_QUERY, mainline: true })
    expect(paramsOfQuery(query)).toBe("?mainline=1")
    expect(filtersOf(query)).toBe("?mainline=1")
    expect(isNarrowed(query)).toBe(true)
    expect(clearFilters(query)).toEqual(DEFAULT_QUERY)
  })
})

describe("the rows", () => {
  it("puts its blocks before its stage, most urgent first", () => {
    expect(stagesOfItem(item(1, {}, "inReview", ["threads", "conflicts"]))).toEqual([
      "conflicts",
      "threads",
      "inReview",
    ])
  })

  it("drops the draft prefix of a title", () => {
    expect(withoutDraftPrefix("Draft: Fix the login")).toBe("Fix the login")
    expect(withoutDraftPrefix("[WIP] Fix the login")).toBe("Fix the login")
    expect(withoutDraftPrefix("Drafting rules")).toBe("Drafting rules")
  })

  it("filters by project, author, pipeline, drafts and words, accents and ! ignored", () => {
    const mr = item(42, { title: "Fix the café redirect after login", draft: true })
    expect(matchesQuery(mr, { ...DEFAULT_QUERY, q: "cafe LOGIN" })).toBe(true)
    expect(matchesQuery(mr, { ...DEFAULT_QUERY, q: "!42" })).toBe(true)
    expect(matchesQuery(mr, { ...DEFAULT_QUERY, q: "branch-42" })).toBe(true)
    expect(matchesQuery(mr, { ...DEFAULT_QUERY, q: "team/api!42" })).toBe(true)
    expect(matchesQuery(mr, { ...DEFAULT_QUERY, q: "logout" })).toBe(false)
    expect(matchesQuery(mr, { ...DEFAULT_QUERY, drafts: false })).toBe(false)
    expect(matchesQuery(mr, { ...DEFAULT_QUERY, project: ["team/web"] })).toBe(false)
    expect(matchesQuery(mr, { ...DEFAULT_QUERY, project: ["team/web", "team/api"] })).toBe(true)
    expect(matchesQuery(mr, { ...DEFAULT_QUERY, author: ["bob"] })).toBe(false)
    expect(matchesQuery(mr, { ...DEFAULT_QUERY, pipeline: ["failed"] })).toBe(false)
    // The author's name is searched too.
    expect(matchesText(mr, "camille martin")).toBe(true)
  })

  it("keeps only those into their project's default branch, never one whose default is unknown", () => {
    const into = item(1)
    const release = item(2, { targetBranch: "release/2.4" })
    const unknown = item(3, { defaultBranch: null })
    expect([into, release, unknown].map((one) => isMainline(one.mergeRequest))).toEqual([
      true,
      false,
      false,
    ])
    const query = { ...DEFAULT_QUERY, mainline: true }
    expect([into, release, unknown].map((one) => matchesQuery(one, query))).toEqual([
      true,
      false,
      false,
    ])
    const views = [view("mine", [into, release, item(4, {}, "ready")])]
    expect(mainlineCountOf(views, { view: "mine", stage: null })).toBe(2)
    expect(mainlineCountOf(views, { view: "mine", stage: "ready" })).toBe(1)
  })

  it("reads reviewers, assignees and every label", () => {
    const mr = item(7, {
      labels: ["RFR", "backend"],
      extras: extras({
        reviewers: [{ ...person("bob", "Bob Durand"), state: "approved" }],
        assignees: [person("zoe")],
      }),
    })
    expect(keepOf({ ...DEFAULT_QUERY, reviewer: ["bob"] })(mr)).toBe(true)
    expect(keepOf({ ...DEFAULT_QUERY, reviewer: ["alice"] })(mr)).toBe(false)
    expect(keepOf({ ...DEFAULT_QUERY, assignee: ["zoe"] })(mr)).toBe(true)
    expect(keepOf({ ...DEFAULT_QUERY, labels: ["RFR", "backend"] })(mr)).toBe(true)
    expect(keepOf({ ...DEFAULT_QUERY, labels: ["RFR", "docs"] })(mr)).toBe(false)
  })

  it("sorts by activity, creation, size, threads, title or project; ties by activity", () => {
    const old = item(1, {
      updatedAt: "2026-11-01T10:00:00Z",
      createdAt: "2026-12-01T00:00:00Z",
      unresolvedThreads: 4,
      extras: extras({ diffStats: { additions: 10, deletions: 2 } }),
    })
    const recent = item(2, {
      updatedAt: "2026-12-05T10:00:00Z",
      createdAt: "2026-10-01T00:00:00Z",
      title: "Alpha",
      project: "team/web",
    })
    const ids = (sort: Parameters<typeof sortItems>[1]) =>
      sortItems([old, recent], sort).map((one) => one.mergeRequest.iid)
    expect(ids("updated")).toEqual([2, 1])
    expect(ids("stale")).toEqual([1, 2])
    expect(ids("created")).toEqual([1, 2])
    expect(ids("oldest")).toEqual([2, 1])
    // One GitLab gave no diff for comes last.
    expect(ids("smallest")).toEqual([1, 2])
    expect(ids("threads")).toEqual([1, 2])
    expect(ids("title")).toEqual([2, 1])
    expect(ids("project")).toEqual([1, 2])
    const sorted = sortedViews([view("mine", [old, recent])], "stale")[0]
    expect(sorted?.items.map((one) => one.mergeRequest.iid)).toEqual([1, 2])
  })

  it("offers every value of every view, counted in the current stage, the most frequent first", () => {
    const views = [
      view("mine", [
        item(
          1,
          {
            labels: ["RFR"],
            extras: extras({ labels: [{ name: "RFR", color: "#1f75cb", textColor: "#FFFFFF" }] }),
          },
          "ready",
        ),
        item(2, { project: "team/web", pipeline: "failed" }, "inProgress", ["pipelineFailed"]),
      ]),
      view("toReview", [
        item(
          3,
          { author: "zoe", role: "review", extras: extras({ author: person("zoe", "Zoé") }) },
          "toReview",
        ),
      ]),
    ]
    const options = filterOptionsOf(views, { view: "mine", stage: null })
    expect(options.project.map((one) => [one.value, one.count])).toEqual([
      ["team/api", 1],
      ["team/web", 1],
    ])
    expect(options.author.map((one) => [one.label, one.count])).toEqual([
      ["Camille Martin", 2],
      ["Zoé", 0],
    ])
    expect(options.labels).toEqual([{ value: "RFR", label: "RFR", count: 1, color: "#1f75cb" }])
    expect(options.pipeline.map((one) => one.value)).toEqual(["success", "failed"])
    const ready = filterOptionsOf(views, { view: "mine", stage: "ready" })
    expect(ready.project.find((one) => one.value === "team/web")?.count).toBe(0)
    // A block is a place too.
    const failed = filterOptionsOf(views, { view: "mine", stage: "pipelineFailed" })
    expect(failed.project.find((one) => one.value === "team/web")?.count).toBe(1)
  })

  it("shows three labels but the ready one, then counts the rest", () => {
    const label = (name: string): LabelLook => ({ name, color: "", textColor: "" })
    const labels = ["rfr", "a", "b", "c", "d"].map(label)
    const shown = shownLabelsOf(labels, "RFR")
    expect(shown.shown.map((one) => one.name)).toEqual(["a", "b", "c"])
    expect(shown.rest.map((one) => one.name)).toEqual(["d"])
    // Asked for by a control: shown, first.
    expect(shownLabelsOf(labels, "RFR", 3, ["rfr"]).shown.map((one) => one.name)).toEqual([
      "rfr",
      "a",
      "b",
    ])
  })

  it("puts the reviewers who hold it back first, who approved last", () => {
    const reviewer = (username: string, state: Reviewer["state"]): Reviewer => ({
      ...person(username),
      state,
    })
    expect(
      reviewersInOrder([
        reviewer("a", "approved"),
        reviewer("b", "unreviewed"),
        reviewer("c", "requested_changes"),
      ]).map((one) => one.username),
    ).toEqual(["c", "b", "a"])
  })
})

describe("the frame", () => {
  const views = [
    view("mine", [
      item(1, {}, "ready"),
      item(2, { draft: true }, "inProgress", ["conflicts"]),
      item(3, {}, "inReview", ["pipelineFailed", "threads"], ["f1"]),
    ]),
    view("toReview", [item(4, { role: "review" }, "toReview")]),
  ]
  const model = (query: Partial<typeof DEFAULT_QUERY> = {}) =>
    frameModel({ views, stages: STAGES, filters: ["f1"], query: { ...DEFAULT_QUERY, ...query } })

  it("counts each place of each view, its blocks apart from its stages", () => {
    const found = model()
    expect(found.groups.map((group) => [group.view.id, group.all])).toEqual([
      ["mine", 3],
      ["toReview", 1],
    ])
    const mine = found.groups[0]
    expect(mine?.stages.map((one) => [one.info.id, one.count])).toEqual([
      ["ready", 1],
      ["inProgress", 1],
      ["awaitingReview", 0],
      ["inReview", 1],
    ])
    expect(mine?.blocks.map((one) => [one.info.id, one.count])).toEqual([
      ["conflicts", 1],
      ["pipelineFailed", 1],
      ["threads", 1],
    ])
    // Every row of the view: nothing narrows it.
    expect(found.rows).toHaveLength(3)
    expect([found.loaded, found.matching]).toEqual([3, null])
  })

  it("shows a stage with its rule, or a block as a place of its own", () => {
    const stage = model({ stage: "ready" })
    expect(stage.stage).toBe("ready")
    expect(stage.rule).toEqual({ literal: "rule of ready" })
    expect(stage.rows.map((one) => one.mergeRequest.iid)).toEqual([1])
    const block = model({ stage: "ready", block: "conflicts" })
    expect([block.stage, block.block]).toEqual([null, "conflicts"])
    expect(block.rows.map((one) => one.mergeRequest.iid)).toEqual([2])
    expect(block.empty).toEqual({ literal: "nothing conflicts" })
    // A block or a stage another view has shows every row.
    expect(model({ block: "toReview" }).block).toBeNull()
    expect(model({ stage: "approved" }).stage).toBeNull()
  })

  it("narrows by the controls, the text and a filter I made, and says how many are left", () => {
    const drafts = model({ drafts: false })
    expect(drafts.rows.map((one) => one.mergeRequest.iid)).toEqual([1, 3])
    expect([drafts.loaded, drafts.matching]).toEqual([3, 2])
    expect(drafts.groups[0]?.blocks.find((one) => one.info.id === "conflicts")?.count).toBe(0)
    const filtered = model({ filter: "f1" })
    expect(filtered.customFilter).toBe("f1")
    expect(filtered.rows.map((one) => one.mergeRequest.iid)).toEqual([3])
    // A filter I no longer have narrows nothing.
    expect(model({ filter: "f9" }).customFilter).toBeNull()
    expect(model({ q: "!2" }).rows.map((one) => one.mergeRequest.iid)).toEqual([2])
  })

  it("shows the first view for an unknown one, and only the places a view I made holds", () => {
    expect(model({ view: "v7" }).view?.view.id).toBe("mine")
    const custom: ViewInfo = {
      id: "v1",
      label: { literal: "Backend" },
      stages: [...STAGE_IDS],
      custom: true,
    }
    const found = frameModel({
      views: [...views, view(custom, [item(5, { role: "other" }, "ready")])],
      stages: STAGES,
      filters: [],
      query: { ...DEFAULT_QUERY, view: "v1", stage: "approved" },
    })
    const group = found.groups[2]
    expect(group?.stages.map((one) => one.info.id)).toEqual(["ready", "approved"])
    expect(group?.blocks).toEqual([])
  })
})

describe("what comes next", () => {
  it("says the most urgent stage in a sentence", () => {
    expect(nextStepOf(item(1, { unresolvedThreads: 3 }, "inReview", ["threads"]), "RFR")).toEqual({
      key: "next.threads",
      count: 3,
    })
    expect(nextStepOf(item(1, {}, "inProgress"), "RFR")).toEqual({
      key: "next.inProgress",
      label: "RFR",
    })
    expect(nextStepOf(item(1, {}, "inReview", ["pipelineFailed", "threads"]), "RFR")).toEqual({
      key: "next.pipelineFailed",
    })
    expect(nextStepOf(item(1, {}, "toReview"), "RFR")).toEqual({ key: "next.toReview" })
  })

  it("counts the merge requests that need me, each once, never others' from my views", () => {
    const ready = item(1, {}, "ready")
    const views = [
      view("mine", [ready, item(2, {}, "inReview"), item(3, {}, "inReview", ["conflicts"])]),
      view("toReview", [item(4, { role: "review" }, "toReview"), item(5, {}, "approved")]),
      view({ id: "v1", label: { literal: "Mine again" }, stages: [...STAGE_IDS], custom: true }, [
        ready,
        item(6, { role: "other" }, "ready"),
      ]),
    ]
    expect(attentionCount(views, STAGES)).toBe(3)
    const state = { views, stages: STAGES }
    expect(badgeStateOf(false, state)).toEqual({ _tag: "Count", count: 3 })
    // GitLab fails: the badge says so, never the count of the last read.
    expect(badgeStateOf(true, state)).toEqual({ _tag: "Unreadable" })
    expect(badgeStateOf(true, null)).toEqual({ _tag: "Unreadable" })
    expect(badgeStateOf(false, null)).toBeNull()
    expect(
      badgeStateOf(false, { views: [view("mine", [item(2, {}, "inReview")])], stages: STAGES }),
    ).toBeNull()
  })

  it("gives the next step and a pipeline their tones", () => {
    expect(nextToneOf({ key: "next.pipelineFailed" })).toBe("danger")
    expect(nextToneOf({ key: "next.threads", count: 2 })).toBe("waiting")
    expect(nextToneOf({ key: "next.ready" })).toBe("success")
    expect(nextToneOf({ key: "next.awaitingReview" })).toBe("neutral")
    expect(pipelineToneOf("failed")).toBe("danger")
    expect(pipelineToneOf("running")).toBe("working")
    expect(pipelineToneOf("manual")).toBe("waiting")
    expect(pipelineToneOf("none")).toBe("neutral")
  })
})

describe("how the reads go", () => {
  it("keeps the plugin's list sources only", () => {
    const all = [
      status(),
      status({ id: "gitlab.opened:team/api!1", source: "opened", key: "team/api!1" }),
      status({ id: "other.synced:all", owner: "other" }),
    ]
    expect(listSourcesOf(all).map((one) => one.id)).toEqual(["gitlab.synced:all"])
  })

  it("sums the sources up: failing first, then reading, the oldest read", () => {
    expect(syncSummaryOf([])).toBeNull()
    expect(syncSummaryOf([status(), status({ readAt: 500 })])).toEqual({
      state: "ok",
      readAt: 500,
      failingSince: null,
      message: null,
      nextAt: null,
    })
    expect(syncSummaryOf([status(), status({ state: "reading" })])?.state).toBe("reading")
    expect(syncSummaryOf([status({ state: "idle", readAt: null })])?.state).toBe("idle")
    const message = { key: "core.connections.read.unreachable", params: { service: "GitLab" } }
    const failing = syncSummaryOf([
      status({ state: "reading" }),
      status({ state: "failing", failingSince: 800, message }),
    ])
    expect(failing).toMatchObject({ state: "failing", failingSince: 800, message })
    // A service that limits the requests is not failing: its own state, its next read said.
    const asked = { key: "core.connections.read.limited", params: { service: "GitLab" } }
    expect(
      syncSummaryOf([
        status({ readAt: 500 }),
        status({ state: "limited", nextAt: 9_000, message: asked }),
        status({ state: "limited", nextAt: 7_000, message: asked }),
      ]),
    ).toEqual({ state: "limited", readAt: 500, failingSince: null, message: asked, nextAt: 7_000 })
    expect(syncSummaryOf([status({ state: "limited" }), status({ state: "failing" })])?.state).toBe(
      "failing",
    )
    expect(isUnreachable({ message })).toBe(true)
    expect(isUnreachable({ message: { key: "core.connections.read.refused" } })).toBe(false)
    expect(isUnreachable({ message: null })).toBe(false)
  })

  it("shows the rows once a read gave them, even when a later one fails", () => {
    expect(viewPhaseOf(view("mine", [item(1)], { status: status({ state: "failing" }) }))).toBe(
      "rows",
    )
    expect(viewPhaseOf(view("mine", [], { status: status() }))).toBe("rows")
  })

  it("waits for the first read, and says it failed rather than showing no merge request", () => {
    const never = { readAt: null, rows: 0 }
    expect(viewPhaseOf(view("mine", []))).toBe("loading")
    expect(viewPhaseOf(view("mine", [], { status: status({ ...never, state: "reading" }) }))).toBe(
      "loading",
    )
    // Limited before any read: the error state, with its sentence, never a loading without end.
    expect(viewPhaseOf(view("mine", [], { status: status({ ...never, state: "limited" }) }))).toBe(
      "error",
    )
    const failed = view("mine", [], { status: status({ ...never, state: "failing" }) })
    expect(viewPhaseOf(failed)).toBe("error")
    expect(listPhaseOf([failed, view("toReview", [], { status: failed.status })])).toBe("error")
    // Any view read shows the list: the others say they are not read yet.
    expect(listPhaseOf([failed, view("toReview", [item(1)])])).toBe("rows")
    expect(listPhaseOf([])).toBe("loading")
  })
})

describe("the editor of a view or a filter", () => {
  const views = [
    view("mine", [
      item(1, { labels: ["backend"] }, "ready"),
      item(2, { draft: true }, "inProgress", ["conflicts"]),
    ]),
    view("toReview", [item(3, { role: "review", labels: ["backend"] }, "toReview")]),
    view({ id: "v1", label: { literal: "Again" }, stages: [...STAGE_IDS], custom: true }, [
      item(1, { labels: ["backend"] }, "ready"),
    ]),
  ]
  const filter = (text: string) => {
    const parsed = parseFilter(text)
    if (parsed._tag !== "Ok") throw new Error(text)
    return parsed.filter
  }

  it("starts from the list's controls", () => {
    expect(
      filterOfQuery({ ...DEFAULT_QUERY, labels: ["backend"], drafts: false }).items,
    ).toHaveLength(2)
    expect(filterOfQuery(DEFAULT_QUERY).items).toEqual([])
  })

  it("counts the synced merge requests a view of it lists, with the views' matcher", () => {
    // Someone else's that no view shows is synced all the same: the preview counts it.
    const synced = [
      ...(views[0]?.items ?? []),
      ...(views[1]?.items ?? []),
      item(5, { role: "other", labels: ["backend"] }, "inProgress"),
    ]
    expect(previewCount(synced, filter("label:backend"), null)).toBe(3)
    expect(previewCount(synced, filter("stage:conflicts"), null)).toBe(1)
    expect(previewCount(synced, filter("author:@me"), "camille")).toBe(
      synced.filter((one) => one.mergeRequest.author === "camille").length,
    )
  })

  it("counts what a filter leaves of the view and the stage shown", () => {
    expect(
      filterPreviewOf(views, { view: "mine", stage: null }, filter("NOT draft"), null),
    ).toEqual({ count: 1, total: 2 })
    expect(
      filterPreviewOf(views, { view: "mine", stage: "conflicts" }, filter("NOT draft"), null),
    ).toEqual({ count: 0, total: 1 })
  })
})

describe("the merge requests as targets", () => {
  const summary = (label: string, views?: ReadonlyArray<string>): TargetSummary => ({
    ref: { kind: "gitlab.merge_request", id: label },
    label,
    title: "A change",
    url: null,
    href: null,
    stages: [],
    ...(views === undefined ? {} : { views }),
  })

  it("names a merge request by its global id under the plugin's kind", () => {
    expect(targetRefOf({ id: "9001" })).toEqual({ kind: "gitlab.merge_request", id: "9001" })
  })

  it("narrows the list to the projects of the targets, in the view that holds them all", () => {
    const path = listPathOf([
      summary("team/web!3", ["toReview"]),
      summary("team/api!1", ["toReview"]),
    ])
    expect(path).not.toBeNull()
    const query = queryOfParams(new URLSearchParams((path ?? "").split("?")[1]))
    expect(path?.startsWith("/merge-requests?")).toBe(true)
    expect(query.view).toBe("toReview")
    expect(query.project).toEqual(["team/api", "team/web"])
    expect(query.stage).toBeNull()
  })

  it("keeps my merge requests when no fixed view holds them all", () => {
    const path = listPathOf([summary("team/api!1", ["mine"]), summary("team/api!2", ["toReview"])])
    expect(queryOfParams(new URLSearchParams((path ?? "").split("?")[1])).view).toBe("mine")
    expect(listPathOf([summary("team/api!1")])).toBe("/merge-requests?project=team%2Fapi")
  })

  it("leads to no narrowed list when no reference names a project", () => {
    expect(listPathOf([])).toBeNull()
    expect(listPathOf([summary("not a reference")])).toBeNull()
  })
})
