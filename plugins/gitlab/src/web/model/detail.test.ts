import { type DataSourceStatus, RemoteFailed } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { describe, expect, it } from "@effect/vitest"
import { Cause } from "effect"
import type {
  Discussion,
  MergeRequest,
  MergeRequestCommit,
  MergeRequestDetail,
  PipelineJob,
} from "../../shared/model.ts"
import {
  blockersOf,
  commitsByDay,
  defaultDiscussionFilter,
  detailRouteOf,
  detailTabOf,
  discussionCountsOf,
  discussionsShown,
  failedJobsOf,
  jobStateOf,
  jobSummaryOf,
  jobsByStage,
  labelsShown,
  lifecycleToneOf,
  mergePanelOf,
  newestDetail,
  pathParts,
  readFailureOf,
  readSignalOf,
  reviewersInOrder,
  unresolvedThreadsOf,
  withoutDraftPrefix,
} from "./detail.ts"

const mergeRequest = (patch: Partial<MergeRequest> = {}): MergeRequest => ({
  id: "1042",
  iid: 42,
  project: "team/api",
  projectId: 1,
  title: "Fix the login redirect",
  url: "https://gitlab.example.com/team/api/-/merge_requests/42",
  state: "opened",
  sourceBranch: "fix-login-redirect",
  targetBranch: "main",
  defaultBranch: "main",
  author: "camille",
  authorName: "Camille",
  labels: [],
  draft: false,
  hasConflicts: false,
  mergeStatus: "mergeable",
  pipeline: "success",
  pipelineUrl: null,
  pipelineSha: null,
  approved: true,
  approvedByMe: false,
  approvedBy: ["bob"],
  approvalsRequired: 1,
  reviewers: ["bob"],
  resolvableThreads: 0,
  unresolvedThreads: 0,
  humanThread: false,
  othersThreads: 0,
  myOpenThread: false,
  role: "mine",
  createdAt: "2026-12-01T10:00:00Z",
  updatedAt: "2026-12-01T10:00:00Z",
  extras: {
    author: { username: "camille", name: "Camille", avatarUrl: null },
    reviewers: [],
    assignees: [],
    labels: [],
    changesCount: null,
    diffStats: null,
    changesMore: false,
    userNotesCount: 0,
    createdAt: "2026-12-01T10:00:00Z",
  },
  ...patch,
})
describe("the merge panel", () => {
  it("is ready when nothing blocks and GitLab says mergeable", () => {
    expect(mergePanelOf(mergeRequest())).toEqual({ _tag: "Ready" })
  })

  it("lists what blocks, in the order a person deals with them", () => {
    const mr = mergeRequest({
      draft: true,
      hasConflicts: true,
      pipeline: "failed",
      unresolvedThreads: 2,
      approved: false,
      mergeStatus: "not_approved",
    })
    expect(blockersOf(mr).map((one) => one._tag)).toEqual([
      "draft",
      "conflicts",
      "pipelineFailed",
      "threads",
      "approvals",
    ])
    expect(mergePanelOf(mr)).toMatchObject({ _tag: "Blocked" })
    expect(blockersOf(mergeRequest({ pipeline: "running" }))).toEqual([{ _tag: "pipelineRunning" }])
  })

  it("does not guess while GitLab checks, and says other when GitLab refuses for its own reason", () => {
    expect(mergePanelOf(mergeRequest({ mergeStatus: "checking" }))).toEqual({ _tag: "Unknown" })
    expect(mergePanelOf(mergeRequest({ mergeStatus: "discussions_not_resolved" }))).toEqual({
      _tag: "Blocked",
      blockers: [{ _tag: "other", status: "discussions_not_resolved" }],
    })
  })

  it("says GitLab's own reasons, who asked for changes, and how many approvals are left", () => {
    expect(blockersOf(mergeRequest({ mergeStatus: "need_rebase" }))).toEqual([
      { _tag: "needsRebase" },
    ])
    expect(blockersOf(mergeRequest({ mergeStatus: "blocked_status" }))).toEqual([
      { _tag: "blocked" },
    ])
    expect(blockersOf(mergeRequest({ mergeStatus: "ci_must_pass", pipeline: "none" }))).toEqual([
      { _tag: "pipelineMissing" },
    ])
    const asked = mergeRequest({
      approved: false,
      approvalsRequired: 2,
      approvedBy: ["alice"],
      mergeStatus: "not_approved",
      extras: {
        ...mergeRequest().extras,
        reviewers: [
          { username: "bob", name: "Bob", avatarUrl: null, state: "requested_changes" },
          { username: "alice", name: "Alice", avatarUrl: null, state: "approved" },
        ],
      },
    })
    expect(blockersOf(asked)).toEqual([
      { _tag: "approvals", left: 1 },
      { _tag: "requestedChanges", names: ["Bob"] },
    ])
    // GitLab's count of approvals left wins over the guess.
    expect(blockersOf(asked, { approvalsLeft: 3 })[0]).toEqual({ _tag: "approvals", left: 3 })
  })

  it("says merged and closed as they are", () => {
    expect(mergePanelOf(mergeRequest({ state: "merged", pipeline: "failed" }))).toEqual({
      _tag: "Merged",
    })
    expect(mergePanelOf(mergeRequest({ state: "closed" }))).toEqual({ _tag: "Closed" })
    // Open in green, merged in violet, closed in red.
    expect(lifecycleToneOf("opened")).toBe("success")
    expect(lifecycleToneOf("merged")).toBe("working")
    expect(lifecycleToneOf("closed")).toBe("danger")
  })

  it("takes GitLab's draft prefix off the title", () => {
    expect(withoutDraftPrefix("Draft: Add webhooks")).toBe("Add webhooks")
    expect(withoutDraftPrefix("[Draft] Add webhooks")).toBe("Add webhooks")
    expect(withoutDraftPrefix("WIP: Add webhooks")).toBe("Add webhooks")
    expect(withoutDraftPrefix("Drafting rules")).toBe("Drafting rules")
  })
})

const note = (id: number, body = "Text") => ({
  id,
  author: { username: "alice", name: "Alice", avatarUrl: null },
  body,
  createdAt: "2026-12-01T10:00:00Z",
  editedAt: null,
  internal: false,
  url: null,
  cut: false,
})

const discussion = (id: string, kind: Discussion["kind"], resolved = false): Discussion => ({
  id,
  kind,
  resolved,
  resolvedBy: null,
  resolvedAt: null,
  position: null,
  outdated: false,
  notes: [note(Number(id.replace(/\D/g, "")) || 1)],
})

describe("the discussions", () => {
  const all = [
    discussion("t1", "thread"),
    discussion("t2", "thread", true),
    discussion("c3", "comment"),
    discussion("a4", "activity"),
    discussion("t5", "thread"),
  ]

  it("counts each filter, GitLab's activity apart", () => {
    expect(discussionCountsOf(all)).toEqual({
      all: 4,
      unresolved: 2,
      resolved: 1,
      comments: 1,
      activity: 1,
    })
  })

  it("shows what a filter holds, the activity only with every discussion and when asked", () => {
    const ids = (filter: Parameters<typeof discussionsShown>[1], activity: boolean) =>
      discussionsShown(all, filter, activity).map((one) => one.id)
    expect(ids("all", false)).toEqual(["t1", "t2", "c3", "t5"])
    expect(ids("all", true)).toEqual(["t1", "t2", "c3", "a4", "t5"])
    expect(ids("unresolved", true)).toEqual(["t1", "t5"])
    expect(ids("resolved", false)).toEqual(["t2"])
    expect(ids("comments", false)).toEqual(["c3"])
  })

  it("opens on the unresolved ones when there are, and lists them for the dialog", () => {
    expect(defaultDiscussionFilter(discussionCountsOf(all))).toBe("unresolved")
    expect(defaultDiscussionFilter(discussionCountsOf([discussion("c1", "comment")]))).toBe("all")
    expect(unresolvedThreadsOf(all).map((one) => one.id)).toEqual(["t1", "t5"])
  })

  it("splits a path into its folder and its file", () => {
    expect(pathParts("src/webhooks/retry.ts")).toEqual({ dir: "src/webhooks/", file: "retry.ts" })
    expect(pathParts("README.md")).toEqual({ dir: "", file: "README.md" })
  })
})

describe("the commits", () => {
  const commit = (sha: string, authoredAt: string): MergeRequestCommit => ({
    sha,
    shortId: sha.slice(0, 8),
    title: `Commit ${sha}`,
    authorName: "Camille",
    authoredAt,
    url: null,
  })

  it("groups them by day, newest day first, keeping GitLab's order within a day", () => {
    const days = commitsByDay([
      commit("a", "2026-12-02T15:00:00"),
      commit("b", "2026-12-02T09:00:00"),
      commit("c", "2026-11-30T09:00:00"),
      commit("d", "not a date"),
    ])
    expect(days.map((one) => [one.day, one.commits.map((c) => c.sha)])).toEqual([
      ["2026-12-02", ["a", "b"]],
      ["2026-11-30", ["c"]],
      ["", ["d"]],
    ])
  })
})

describe("the pipeline's jobs", () => {
  const job = (id: number, stage: string, status: string, allowFailure = false): PipelineJob => ({
    id,
    name: `job-${id}`,
    stage,
    status,
    allowFailure,
    trigger: false,
    duration: null,
    queuedDuration: null,
    url: null,
    failureReason: null,
  })
  const jobs = [
    job(1, "build", "success"),
    job(2, "test", "success"),
    job(3, "test", "failed", true),
    job(4, "test", "failed"),
    job(5, "deploy", "skipped"),
    job(6, "deploy", "manual"),
  ]

  it("says each job's state, a failure allowed apart", () => {
    expect(jobs.map(jobStateOf)).toEqual([
      "success",
      "success",
      "allowedFailure",
      "failed",
      "skipped",
      "other",
    ])
    expect(jobStateOf(job(7, "x", "pending"))).toBe("running")
  })

  it("groups them by stage in their order, each stage as its worst job", () => {
    expect(jobsByStage(jobs).map((stage) => [stage.name, stage.state, stage.jobs.length])).toEqual([
      ["build", "success", 1],
      ["test", "failed", 3],
      ["deploy", "other", 2],
    ])
  })

  it("orders the stages as GitLab made them, by their first job, whatever the listing", () => {
    const listed = [
      job(12, "test", "success"),
      job(11, "build", "success"),
      job(13, "test", "success"),
    ]
    expect(jobsByStage(listed).map((stage) => stage.name)).toEqual(["build", "test"])
  })

  it("sums them up, and lists the failed ones, those that block first", () => {
    expect(jobSummaryOf(jobs)).toEqual({
      success: 2,
      failed: 1,
      allowedFailure: 1,
      running: 0,
      skipped: 1,
      other: 1,
    })
    expect(failedJobsOf(jobs).map((one) => one.id)).toEqual([4, 3])
  })
})

describe("the route of the page", () => {
  it("leads to each tab, the overview without one", () => {
    expect(detailRouteOf("team/api!42", "overview")).toBe("/p/gitlab/mr/team/api!42")
    expect(detailRouteOf("team/api!42", "pipeline")).toBe("/p/gitlab/mr/team/api!42/pipeline")
  })

  it("opens the overview for the changes, until the diff is shown", () => {
    expect(detailTabOf("changes")).toBe("overview")
    expect(detailTabOf("commits")).toBe("commits")
  })
})

describe("the reads of a merge request", () => {
  const detail = (readAt: number): MergeRequestDetail => ({
    mergeRequest: mergeRequest(),
    stage: "ready",
    blocks: [],
    description: "",
    facts: {
      mergeUser: null,
      mergedAt: null,
      closedAt: null,
      milestone: null,
      tasks: null,
      squash: false,
      removeSourceBranch: true,
      autoMerge: false,
      mergeError: null,
      divergedCommits: null,
      fork: false,
      sha: null,
      upvotes: 0,
      downvotes: 0,
      approvalsLeft: 0,
      approvedBy: [],
      approvalRules: [],
    },
    discussions: [],
    descriptionCut: false,
    discussionsCut: false,
    workspace: { _tag: "Nowhere", reason: literal("none") },
    readAt,
  })

  it("shows the latest read, the store's on a tie", () => {
    const held = detail(100)
    const fresh = detail(200)
    expect(newestDetail(held, fresh)).toBe(fresh)
    expect(newestDetail(detail(300), fresh)?.readAt).toBe(300)
    const tie = detail(100)
    expect(newestDetail(held, tie)).toBe(held)
    expect(newestDetail(null, fresh)).toBe(fresh)
    expect(newestDetail(held, null)).toBe(held)
    expect(newestDetail(null, null)).toBe(null)
  })

  it("moves with the latest read of the plugin's own sources only", () => {
    const status = (owner: string, readAt: number | null): DataSourceStatus => ({
      id: `${owner}.synced:all`,
      owner,
      source: "synced",
      key: "all",
      label: literal("Synced"),
      state: readAt === null ? "idle" : "ok",
      readAt,
      failingSince: null,
      message: null,
      nextAt: null,
      rows: 0,
      live: false,
    })
    expect(readSignalOf([], "gitlab")).toBe(null)
    expect(readSignalOf([status("gitlab", null)], "gitlab")).toBe(null)
    expect(
      readSignalOf(
        [status("gitlab", 10), status("other", 99), status("gitlab", 30), status("gitlab", null)],
        "gitlab",
      ),
    ).toBe(30)
  })

  it("tells GitLab's reason of a failure apart from anything else", () => {
    const missing = readFailureOf(
      Cause.fail(new RemoteFailed({ message: literal("Not there"), reason: "missing" })),
    )
    expect(missing).toEqual({ reason: "missing", message: literal("Not there") })
    const broken = readFailureOf(Cause.die(new Error("boom")))
    expect(broken).toEqual({ reason: null, message: literal("boom") })
  })
})

describe("the people and labels of the header", () => {
  it("puts who asks for changes first and who approved last", () => {
    const reviewer = (
      username: string,
      state: MergeRequest["extras"]["reviewers"][number]["state"],
    ) => ({
      username,
      name: username,
      avatarUrl: null,
      state,
    })
    const ordered = reviewersInOrder([
      reviewer("ana", "approved"),
      reviewer("bob", "unreviewed"),
      reviewer("eve", "requested_changes"),
    ])
    expect(ordered.map((one) => one.username)).toEqual(["eve", "bob", "ana"])
  })

  it("shows a few labels and names the rest", () => {
    const label = (name: string) => ({ name, color: "", textColor: "" })
    const split = labelsShown([label("a"), label("b"), label("c")], 2)
    expect(split.shown.map((one) => one.name)).toEqual(["a", "b"])
    expect(split.rest.map((one) => one.name)).toEqual(["c"])
  })
})
