import type { DataSourceStatus, TargetSummary } from "@daive/sdk/contracts"
import { restoredQuery } from "@daive/sdk/web"
import { describe, expect, it } from "vitest"
import { parseFilter } from "../../shared/filter.ts"
import type {
  LabelLook,
  PullRequest,
  PullRequestExtras,
  PullRequestItem,
  PullRequestView,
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
  mainlineCountOf,
  matchesQuery,
  matchesText,
  nextStepOf,
  nextToneOf,
  paramsOfQuery,
  queryOfParams,
  reviewersInOrder,
  shownLabelsOf,
  sortedViews,
  sortItems,
  stagesOfItem,
  syncSummaryOf,
  targetRefOf,
  viewPhaseOf,
} from "./list.ts"
import { filterOfQuery, filterPreviewOf, previewCount } from "./views.ts"

// Made-up people and projects.
const person = (username: string, name = username) => ({ username, name, avatarUrl: null })

const extras = (more: Partial<PullRequestExtras> = {}): PullRequestExtras => ({
  author: person("camille", "Camille Martin"),
  reviewers: [],
  assignees: [],
  labels: [],
  changesCount: 3,
  diffStats: { additions: 100, deletions: 20 },
  commentsCount: 0,
  ...more,
})

const pullRequest = (number: number, more: Partial<PullRequest> = {}): PullRequest => ({
  id: `PR_${number}`,
  number,
  repository: "acme/api",
  repositoryId: "R_1",
  isPublic: false,
  title: `Pull request ${number}`,
  url: `https://github.example.test/acme/api/pull/${number}`,
  state: "open",
  sourceBranch: `branch-${number}`,
  targetBranch: "main",
  defaultBranch: "main",
  headSha: "abc",
  headAuthor: "camille",
  commits: 1,
  fromFork: false,
  author: "camille",
  authorName: "Camille Martin",
  labels: [],
  draft: false,
  hasConflicts: false,
  mergeState: "CLEAN",
  settled: true,
  checks: "success",
  checksUrl: `https://github.example.test/acme/api/pull/${number}/checks`,
  failedChecks: [],
  optionalFailed: 0,
  awaitedChecks: [],
  checksAt: null,
  approved: false,
  approvedByMe: false,
  approvedBy: [],
  approvalsLeft: 0,
  changesRequestedBy: [],
  reviewers: [],
  askedOfMe: false,
  reviewedByMe: false,
  reviewed: false,
  threads: 0,
  unresolvedThreads: 0,
  othersThreads: 0,
  othersUnresolved: 0,
  closes: [],
  role: "mine",
  createdAt: "2026-11-20T10:00:00Z",
  updatedAt: "2026-12-01T10:00:00Z",
  extras: extras(),
  ...more,
})

const item = (
  number: number,
  more: Partial<PullRequest> = {},
  stage: StageId = "draft",
  blocks: ReadonlyArray<StageId> = [],
  filters: ReadonlyArray<string> = [],
): PullRequestItem => ({
  pullRequest: pullRequest(number, more),
  stage,
  blocks,
  filters,
  fetchedAt: 0,
})

const BLOCKS: ReadonlyArray<StageId> = ["conflicts", "checksFailed", "threads"]
const ATTENTION: ReadonlyArray<StageId> = [
  "conflicts",
  "checksFailed",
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
      "checksFailed",
      "threads",
      "ready",
      "draft",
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
  items: ReadonlyArray<PullRequestItem>,
  more: Partial<PullRequestView> = {},
): PullRequestView => ({
  view: typeof info === "string" ? VIEWS_INFO[info] : info,
  items,
  status: null,
  ...more,
})

const status = (more: Partial<DataSourceStatus> = {}): DataSourceStatus => ({
  id: "github.synced:all",
  owner: "github",
  source: "synced",
  key: "all",
  label: { literal: "Synced pull requests" },
  state: "ok",
  readAt: 1_000,
  failingSince: null,
  message: null,
  nextAt: 2_000,
  live: false,
  rows: 3,
  ...more,
})

describe("the list's query", () => {
  it("reads the route's query, and writes only what differs from the defaults", () => {
    expect(queryOfParams(new URLSearchParams())).toEqual(DEFAULT_QUERY)
    const query = queryOfParams(
      new URLSearchParams(
        "view=toReview&stage=ready&block=conflicts&q=login&checks=failed,success&reviewer=bob,alice&labels=RFR&drafts=0&sort=oldest",
      ),
    )
    expect(query).toMatchObject({
      view: "toReview",
      stage: "ready",
      block: "conflicts",
      q: "login",
      checks: ["failed", "success"],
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
    expect(LIST_MEMORY.keyOf(query)).toBe("daive.github.list.toReview")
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
    const query = queryOfParams(new URLSearchParams("view=all&checks=green,failed&sort=size"))
    expect(query.view).toBe("mine")
    expect(query.checks).toEqual(["failed"])
    expect(query.sort).toBe("updated")
    expect(queryOfParams(new URLSearchParams("view=v3")).view).toBe("v3")
  })

  it("says when GitHub's controls narrow the list, and clears them without the view or sort", () => {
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

  it("filters by repository, author, checks, drafts and words, accents and # ignored", () => {
    const pr = item(42, { title: "Fix the café redirect after login", draft: true })
    expect(matchesQuery(pr, { ...DEFAULT_QUERY, q: "cafe LOGIN" })).toBe(true)
    expect(matchesQuery(pr, { ...DEFAULT_QUERY, q: "#42" })).toBe(true)
    expect(matchesQuery(pr, { ...DEFAULT_QUERY, q: "branch-42" })).toBe(true)
    expect(matchesQuery(pr, { ...DEFAULT_QUERY, q: "acme/api#42" })).toBe(true)
    expect(matchesQuery(pr, { ...DEFAULT_QUERY, q: "logout" })).toBe(false)
    expect(matchesQuery(pr, { ...DEFAULT_QUERY, drafts: false })).toBe(false)
    expect(matchesQuery(pr, { ...DEFAULT_QUERY, repository: ["acme/web"] })).toBe(false)
    expect(matchesQuery(pr, { ...DEFAULT_QUERY, repository: ["acme/web", "acme/api"] })).toBe(true)
    expect(matchesQuery(pr, { ...DEFAULT_QUERY, author: ["bob"] })).toBe(false)
    expect(matchesQuery(pr, { ...DEFAULT_QUERY, checks: ["failed"] })).toBe(false)
    // The author's name is searched too.
    expect(matchesText(pr, "camille martin")).toBe(true)
  })

  it("keeps only those into their repository's default branch, never one whose default is unknown", () => {
    const into = item(1)
    const release = item(2, { targetBranch: "release/2.4" })
    const unknown = item(3, { defaultBranch: null })
    expect([into, release, unknown].map((one) => isMainline(one.pullRequest))).toEqual([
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
    const pr = item(7, {
      labels: ["RFR", "backend"],
      extras: extras({
        reviewers: [{ ...person("bob", "Bob Durand"), state: "approved", team: false }],
        assignees: [person("zoe")],
      }),
    })
    expect(keepOf({ ...DEFAULT_QUERY, reviewer: ["bob"] })(pr)).toBe(true)
    expect(keepOf({ ...DEFAULT_QUERY, reviewer: ["alice"] })(pr)).toBe(false)
    expect(keepOf({ ...DEFAULT_QUERY, assignee: ["zoe"] })(pr)).toBe(true)
    expect(keepOf({ ...DEFAULT_QUERY, labels: ["RFR", "backend"] })(pr)).toBe(true)
    expect(keepOf({ ...DEFAULT_QUERY, labels: ["RFR", "docs"] })(pr)).toBe(false)
  })

  it("sorts by activity, creation, size, threads, title or repository; ties by activity", () => {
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
      repository: "acme/web",
    })
    const ids = (sort: Parameters<typeof sortItems>[1]) =>
      sortItems([old, recent], sort).map((one) => one.pullRequest.number)
    expect(ids("updated")).toEqual([2, 1])
    expect(ids("stale")).toEqual([1, 2])
    expect(ids("created")).toEqual([1, 2])
    expect(ids("oldest")).toEqual([2, 1])
    expect(ids("smallest")).toEqual([1, 2])
    expect(ids("threads")).toEqual([1, 2])
    expect(ids("title")).toEqual([2, 1])
    expect(ids("repository")).toEqual([1, 2])
    const sorted = sortedViews([view("mine", [old, recent])], "stale")[0]
    expect(sorted?.items.map((one) => one.pullRequest.number)).toEqual([1, 2])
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
        item(2, { repository: "acme/web", checks: "failed" }, "draft", ["checksFailed"]),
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
    expect(options.repository.map((one) => [one.value, one.count])).toEqual([
      ["acme/api", 1],
      ["acme/web", 1],
    ])
    expect(options.author.map((one) => [one.label, one.count])).toEqual([
      ["Camille Martin", 2],
      ["Zoé", 0],
    ])
    expect(options.labels).toEqual([{ value: "RFR", label: "RFR", count: 1, color: "#1f75cb" }])
    expect(options.checks.map((one) => one.value)).toEqual(["success", "failed"])
    const ready = filterOptionsOf(views, { view: "mine", stage: "ready" })
    expect(ready.repository.find((one) => one.value === "acme/web")?.count).toBe(0)
    // A block is a place too.
    const failed = filterOptionsOf(views, { view: "mine", stage: "checksFailed" })
    expect(failed.repository.find((one) => one.value === "acme/web")?.count).toBe(1)
  })

  it("shows three labels, those asked for first, then counts the rest", () => {
    const labels = ["a", "b", "c", "d"].map(
      (name): LabelLook => ({ name, color: "", textColor: "" }),
    )
    const names = (wanted?: ReadonlyArray<string>) => {
      const { shown, rest } = shownLabelsOf(labels, 3, wanted)
      return [shown, rest].map((all) => all.map((one) => one.name))
    }
    expect(names()).toEqual([["a", "b", "c"], ["d"]])
    expect(names(["d"])).toEqual([["d", "a", "b"], ["c"]])
  })

  it("puts the reviewers who hold it back first, who approved last", () => {
    const reviewer = (username: string, state: Reviewer["state"]): Reviewer => ({
      ...person(username),
      state,
      team: false,
    })
    expect(
      reviewersInOrder([
        reviewer("a", "approved"),
        reviewer("b", "awaited"),
        reviewer("c", "requested_changes"),
      ]).map((one) => one.username),
    ).toEqual(["c", "b", "a"])
  })
})

describe("the frame", () => {
  const views = [
    view("mine", [
      item(1, {}, "ready"),
      item(2, { draft: true }, "draft", ["conflicts"]),
      item(3, {}, "inReview", ["checksFailed", "threads"], ["f1"]),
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
      ["draft", 1],
      ["awaitingReview", 0],
      ["inReview", 1],
    ])
    expect(mine?.blocks.map((one) => [one.info.id, one.count])).toEqual([
      ["conflicts", 1],
      ["checksFailed", 1],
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
    expect(stage.rows.map((one) => one.pullRequest.number)).toEqual([1])
    const block = model({ stage: "ready", block: "conflicts" })
    expect([block.stage, block.block]).toEqual([null, "conflicts"])
    expect(block.rows.map((one) => one.pullRequest.number)).toEqual([2])
    expect(block.empty).toEqual({ literal: "nothing conflicts" })
    // A block or a stage another view has shows every row.
    expect(model({ block: "toReview" }).block).toBeNull()
    expect(model({ stage: "approved" }).stage).toBeNull()
  })

  it("narrows by the controls, the text and a filter I made, and says how many are left", () => {
    const drafts = model({ drafts: false })
    expect(drafts.rows.map((one) => one.pullRequest.number)).toEqual([1, 3])
    expect([drafts.loaded, drafts.matching]).toEqual([3, 2])
    expect(drafts.groups[0]?.blocks.find((one) => one.info.id === "conflicts")?.count).toBe(0)
    const filtered = model({ filter: "f1" })
    expect(filtered.customFilter).toBe("f1")
    expect(filtered.rows.map((one) => one.pullRequest.number)).toEqual([3])
    // A filter I no longer have narrows nothing.
    expect(model({ filter: "f9" }).customFilter).toBeNull()
    expect(model({ q: "#2" }).rows.map((one) => one.pullRequest.number)).toEqual([2])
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
  it("says it is ready, or everything that holds mine back; for a review, where I stand", () => {
    expect(nextStepOf(item(1, {}, "ready"))).toEqual({ _tag: "Ready" })
    const held = { hasConflicts: true, checks: "failed", failedChecks: ["e2e"] } as const
    const next = nextStepOf(item(1, { ...held, othersUnresolved: 3 }, "inReview"))
    expect(next).toMatchObject({
      _tag: "NotReady",
      reasons: [
        { key: "github.ready.conflicts" },
        { key: "github.ready.failed" },
        { key: "github.ready.threads", params: { count: 3 } },
      ],
    })
    expect(nextStepOf(item(1, {}, "toReview"))).toEqual({ _tag: "Review", stage: "toReview" })
  })

  it("counts the pull requests that need me, each once, never others' from my views", () => {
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
    // GitHub fails: the badge says so, never the count of the last read.
    expect(badgeStateOf(true, state)).toEqual({ _tag: "Unreadable" })
    expect(badgeStateOf(true, null)).toEqual({ _tag: "Unreadable" })
    expect(badgeStateOf(false, null)).toBeNull()
    expect(
      badgeStateOf(false, { views: [view("mine", [item(2, {}, "inReview")])], stages: STAGES }),
    ).toBeNull()
  })

  it("gives a row the tone of its most urgent block, else of its stage", () => {
    expect(nextToneOf(item(1, {}, "inReview", ["checksFailed"]))).toBe("danger")
    expect(nextToneOf(item(1, {}, "inReview", ["threads"]))).toBe("waiting")
    expect(nextToneOf(item(1, {}, "toReview"))).toBe("waiting")
    expect(nextToneOf(item(1, {}, "ready"))).toBe("success")
    expect(nextToneOf(item(1, {}, "awaitingReview"))).toBe("neutral")
  })
})

describe("how the reads go", () => {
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
    const message = { key: "core.connections.read.unreachable", params: { service: "GitHub" } }
    const failing = syncSummaryOf([
      status({ state: "reading" }),
      status({ state: "failing", failingSince: 800, message }),
    ])
    expect(failing).toMatchObject({ state: "failing", failingSince: 800, message })
    // A service that limits the requests is not failing: its own state, its next read said.
    const asked = { key: "core.connections.read.limited", params: { service: "GitHub" } }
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

  it("waits for the first read, and says it failed rather than showing no pull request", () => {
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
      item(2, { draft: true }, "draft", ["conflicts"]),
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

  it("counts the synced pull requests a view of it lists, with the views' matcher", () => {
    // Someone else's that no view shows is synced all the same: the preview counts it.
    const synced = [
      ...(views[0]?.items ?? []),
      ...(views[1]?.items ?? []),
      item(5, { role: "other", labels: ["backend"] }, "draft"),
    ]
    expect(previewCount(synced, filter("label:backend"), null)).toBe(3)
    expect(previewCount(synced, filter("stage:conflicts"), null)).toBe(1)
    expect(previewCount(synced, filter("author:@me"), "camille")).toBe(
      synced.filter((one) => one.pullRequest.author === "camille").length,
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

describe("the pull requests as targets", () => {
  const summary = (label: string, views?: ReadonlyArray<string>): TargetSummary => ({
    ref: { kind: "github.pull_request", id: label },
    label,
    title: "A change",
    url: null,
    href: null,
    stages: [],
    ...(views === undefined ? {} : { views }),
  })

  it("names a pull request by its global id under the plugin's kind", () => {
    expect(targetRefOf({ id: "PR_1" })).toEqual({ kind: "github.pull_request", id: "PR_1" })
  })

  it("narrows the list to the repositories of the targets, in the view that holds them all", () => {
    const path = listPathOf([
      summary("acme/web#3", ["toReview"]),
      summary("acme/api#1", ["toReview"]),
    ])
    expect(path).not.toBeNull()
    const query = queryOfParams(new URLSearchParams((path ?? "").split("?")[1]))
    expect(path?.startsWith("/pull-requests?")).toBe(true)
    expect(query.view).toBe("toReview")
    expect(query.repository).toEqual(["acme/api", "acme/web"])
    expect(query.stage).toBeNull()
  })

  it("keeps my pull requests when no fixed view holds them all", () => {
    const path = listPathOf([summary("acme/api#1", ["mine"]), summary("acme/api#2", ["toReview"])])
    expect(queryOfParams(new URLSearchParams((path ?? "").split("?")[1])).view).toBe("mine")
    expect(listPathOf([summary("acme/api#1")])).toBe("/pull-requests?repo=acme%2Fapi")
  })

  it("leads to no narrowed list when no reference names a repository", () => {
    expect(listPathOf([])).toBeNull()
    expect(listPathOf([summary("not a reference")])).toBeNull()
  })
})
