import type { FakeDiscussion, FakeJob, FakeMergeRequest, FakeWorld } from "./state.ts"

/** The token the sandbox saves in the settings and the fake accepts: made up, never a real one. */
export const FAKE_TOKEN = "sandbox-fake-token-0000"

/** The person the token is: the sandbox's "me". */
export const ME = "camille"

/** The branch of `team/api!42`, pushed to the remote of the sandbox's repository `api`. */
export const MR_42_BRANCH = "fix-login-redirect"

/** The branch of `team/api!57` (the cue `review-requested`), pushed to the same remote. */
export const MR_57_BRANCH = "audit-export"

export const HOUR = 3_600_000

export const job = (
  id: number,
  name: string,
  stage: string,
  status: string,
  more: Partial<FakeJob> = {},
): FakeJob => ({
  id,
  name,
  stage,
  status,
  allowFailure: false,
  duration: 40 + ((id * 37) % 200),
  ...more,
})

/** A comment on its own, not a thread: it cannot be resolved. */
export const comment = (input: {
  readonly id: number
  readonly author: string
  readonly body: string
  readonly at: string
  readonly internal?: boolean
}): FakeDiscussion => ({
  id: `c${input.id}`,
  notes: [
    {
      id: input.id,
      author: input.author,
      body: input.body,
      resolvable: false,
      resolved: false,
      createdAt: input.at,
      path: null,
      line: null,
      ...(input.internal === true ? { internal: true } : {}),
    },
  ],
})

/** What GitLab writes itself: a push, a label. */
const activity = (id: number, author: string, body: string, at: string): FakeDiscussion => ({
  id: `s${id}`,
  notes: [
    {
      id,
      author,
      body,
      resolvable: false,
      resolved: false,
      createdAt: at,
      path: null,
      line: null,
      system: true,
    },
  ],
})

/** Commits of a branch, the newest first, an hour apart. */
export const commits = (
  ago: (hours: number) => string,
  from: number,
  author: string,
  titles: ReadonlyArray<string>,
) =>
  titles.map((title, index) => ({
    sha: `${(from + index).toString(16).padStart(8, "0")}${"5e1f0a9c".repeat(4)}`,
    title,
    author,
    at: ago((from % 7) + index * 3),
  }))

export const thread = (input: {
  readonly id: number
  readonly author: string
  readonly body: string
  readonly at: string
  readonly resolved?: boolean
  readonly path?: string
  readonly line?: number
  readonly replies?: ReadonlyArray<{ readonly author: string; readonly body: string }>
  readonly resolvedBy?: string
}): FakeDiscussion => ({
  id: `d${input.id}`,
  notes: [
    {
      id: input.id,
      author: input.author,
      body: input.body,
      resolvable: true,
      resolved: input.resolved ?? false,
      createdAt: input.at,
      path: input.path ?? null,
      line: input.line ?? null,
      ...(input.resolvedBy === undefined ? {} : { resolvedBy: input.resolvedBy }),
    },
    ...(input.replies ?? []).map((reply, index) => ({
      id: input.id * 10 + index + 1,
      author: reply.author,
      body: reply.body,
      resolvable: true,
      resolved: input.resolved ?? false,
      createdAt: input.at,
      path: null,
      line: null,
    })),
  ],
})

/**
 * The world of a new sandbox: one merge request per stage of the rule table, `team/api!42` (my
 * merge request in progress, its branch on the `api` remote, the one the cues move), and merge
 * requests of `team/web`, a project no workspace has. `team/api!38` has manual jobs to start.
 */
export const initialWorld = (now: number): FakeWorld => {
  const ago = (hours: number) => new Date(now - hours * HOUR).toISOString()
  const base = {
    description: "",
    state: "opened" as const,
    targetBranch: "main",
    assignees: [],
    reviewers: [],
    labels: [],
    draft: false,
    hasConflicts: false,
    pipeline: null,
    jobs: [],
    approvalsRequired: 1,
    approvedBy: [],
    discussions: [],
  }
  const success = (id: number) => ({ id, status: "success", sha: `a1b2c3${id}` })
  const mergeRequests: ReadonlyArray<FakeMergeRequest> = [
    {
      ...base,
      id: 1042,
      iid: 42,
      projectId: 1,
      title: "Fix login redirect",
      description:
        "After signing in, people land on the home page instead of the page they asked for.\n\n- Keep the `next` parameter through the login form\n- Redirect to it once signed in\n\nCloses #17.",
      sourceBranch: MR_42_BRANCH,
      author: ME,
      pipeline: { id: 5001, status: "running", sha: "9f8e7d6" },
      jobs: [job(6001, "lint", "test", "success"), job(6002, "unit", "test", "running")],
      changes: 4,
      lines: { additions: 38, deletions: 12 },
      commits: commits(ago, 0x4201, ME, [
        "Redirect to next once signed in",
        "Keep the next parameter through the login form",
        "Test the redirect after login",
      ]),
      createdAt: ago(30),
      updatedAt: ago(2),
    },
    {
      ...base,
      id: 1038,
      iid: 38,
      projectId: 1,
      title: "Add rate limiting to the public endpoints",
      sourceBranch: "rate-limit",
      author: ME,
      labels: ["RFR", "backend"],
      reviewers: ["alice"],
      pipeline: success(5002),
      // Its deploys wait for someone to start them; two jobs share a name.
      jobs: [
        job(6201, "build", "build", "success"),
        job(6202, "smoke", "test", "success"),
        job(6203, "deploy-review", "deploy", "manual"),
        job(6204, "smoke", "deploy", "manual"),
        // It starts a pipeline of its own.
        job(6205, "review-app", "deploy", "manual", { child: null }),
      ],
      approvedBy: ["alice"],
      changes: 7,
      lines: { additions: 120, deletions: 30 },
      squash: true,
      removeSourceBranch: true,
      commits: commits(ago, 0x3801, ME, ["Limit the public endpoints", "Read RATE_LIMIT"]),
      discussions: [
        thread({
          id: 7001,
          author: "alice",
          body: "Should the limit be configurable per client?",
          at: ago(20),
          resolved: true,
          path: "src/limits.js",
          line: 12,
          replies: [{ author: ME, body: "Done, it reads `RATE_LIMIT` now." }],
        }),
      ],
      createdAt: ago(72),
      updatedAt: ago(5),
    },
    {
      ...base,
      id: 1040,
      iid: 40,
      projectId: 1,
      title: "Document the health endpoint",
      sourceBranch: "docs-health",
      author: ME,
      labels: ["RFR", "docs"],
      reviewers: ["bob"],
      pipeline: success(5003),
      changes: 1,
      lines: { additions: 24, deletions: 0 },
      discussions: [
        thread({
          id: 7002,
          author: "sa_review_bot",
          body: "Automated review: no issue found.",
          at: ago(6),
          resolved: true,
        }),
      ],
      createdAt: ago(10),
      updatedAt: ago(6),
    },
    {
      ...base,
      id: 1041,
      iid: 41,
      projectId: 1,
      title: "Paginate the orders list",
      description: [
        "The orders list loads every order at once: on a big account it takes seconds.",
        "",
        "## Changes",
        "",
        "- [x] Ask the database for one page (`LIMIT`/`OFFSET`)",
        "- [x] Show the pager under the list",
        "- [ ] Test the last page",
        "",
        "Follows !38.",
      ].join("\n"),
      sourceBranch: "orders-pagination",
      author: ME,
      labels: ["RFR", "backend"],
      reviewers: ["bob", "alice"],
      reviewStates: { bob: "requested_changes", alice: "approved" },
      approvalsRequired: 2,
      approvedBy: ["alice"],
      pipeline: success(5004),
      jobs: [
        job(6101, "build", "build", "success"),
        job(6102, "lint", "test", "success"),
        job(6103, "unit", "test", "success"),
      ],
      changes: 6,
      lines: { additions: 86, deletions: 41 },
      approvalRules: [
        { name: "Backend", required: 1, eligible: ["alice"] },
        { name: "Orders", required: 1, eligible: ["bob"] },
      ],
      milestone: {
        title: "2026.12",
        dueDate: new Date(now + 6 * 24 * HOUR).toISOString().slice(0, 10),
      },
      squash: true,
      removeSourceBranch: true,
      divergedCommits: 2,
      commits: commits(ago, 0x4101, ME, [
        "Show the pager under the orders list",
        "Ask the database for one page of orders",
        "Count the orders once",
        "Name the page size",
        "Paginate the orders query",
      ]),
      discussions: [
        comment({ id: 7010, author: "alice", body: "Thanks! I'll look at it today.", at: ago(30) }),
        activity(7011, ME, "added 2 commits", ago(29)),
        thread({
          id: 7012,
          author: "alice",
          body: "Why remove the default sort?",
          at: ago(28),
          resolved: true,
          resolvedBy: ME,
          path: "src/orders.js",
          line: 12,
          replies: [{ author: ME, body: "The query sorts by `created_at` now: no need twice." }],
        }),
        comment({
          id: 7013,
          author: "bob",
          body: "Ping me before merging: the release is on Thursday.",
          at: ago(20),
          internal: true,
        }),
        thread({
          id: 7003,
          author: "bob",
          body: "This loads every order before cutting the page: can it ask the database for one page?",
          at: ago(3),
          path: "src/orders.js",
          line: 27,
          replies: [{ author: ME, body: "Good point: `LIMIT` and `OFFSET` it is." }],
        }),
        thread({
          id: 7004,
          author: "bob",
          body: "A test for the last page would help.",
          at: ago(3),
          path: "src/orders.test.js",
          line: 4,
        }),
      ],
      createdAt: ago(48),
      updatedAt: ago(3),
    },
    {
      ...base,
      id: 1037,
      iid: 37,
      projectId: 1,
      title: "Upgrade the HTTP framework",
      sourceBranch: "upgrade-http",
      author: ME,
      hasConflicts: true,
      reviewers: ["bob"],
      changes: 23,
      lines: { additions: 412, deletions: 388 },
      pipeline: success(5005),
      createdAt: ago(120),
      updatedAt: ago(26),
    },
    {
      ...base,
      id: 2012,
      iid: 12,
      projectId: 2,
      title: "Dark mode for the settings page",
      sourceBranch: "settings-dark-mode",
      author: ME,
      draft: true,
      pipeline: { id: 5006, status: "failed", sha: "c0ffee1" },
      jobs: [
        job(6003, "build", "build", "success"),
        job(6005, "lint", "test", "success"),
        job(6004, "e2e", "test", "failed", { failureReason: "script_failure" }),
        job(6006, "visual", "test", "failed", {
          allowFailure: true,
          failureReason: "script_failure",
        }),
        job(6007, "deploy-preview", "deploy", "skipped"),
      ],
      labels: ["frontend"],
      reviewers: ["alice"],
      changes: 12,
      lines: { additions: 164, deletions: 57 },
      commits: commits(ago, 0x1201, ME, [
        "Dark mode for the settings page",
        "Use the theme tokens",
      ]),
      createdAt: ago(8),
      updatedAt: ago(1),
    },
    {
      ...base,
      id: 1043,
      iid: 43,
      projectId: 1,
      title: "Cache the product catalog",
      sourceBranch: "catalog-cache",
      author: "alice",
      reviewers: [ME],
      labels: ["RFR", "backend"],
      changes: 3,
      lines: { additions: 45, deletions: 6 },
      pipeline: success(5007),
      createdAt: ago(4),
      updatedAt: ago(4),
    },
    {
      ...base,
      id: 1035,
      iid: 35,
      projectId: 1,
      title: "Retry failed webhooks",
      sourceBranch: "webhook-retry",
      author: "bob",
      reviewers: [ME],
      reviewStates: { [ME]: "review_started" },
      labels: ["RFR"],
      changes: 9,
      lines: { additions: 98, deletions: 17 },
      pipeline: success(5008),
      discussions: [
        thread({
          id: 7005,
          author: ME,
          body: "What happens after the last retry? A log line would help.",
          at: ago(9),
          path: "src/webhooks.js",
          line: 40,
        }),
      ],
      createdAt: ago(50),
      updatedAt: ago(9),
    },
    {
      ...base,
      id: 2009,
      iid: 9,
      projectId: 2,
      title: "Fix the footer links",
      sourceBranch: "footer-links",
      author: "alice",
      reviewers: [ME],
      labels: ["RFR", "frontend"],
      changes: 2,
      lines: { additions: 4, deletions: 4 },
      pipeline: success(5009),
      approvedBy: [ME],
      createdAt: ago(30),
      updatedAt: ago(12),
    },
    // Others' merge requests, where I am neither author, assignee nor reviewer: only a sync query
    // that keeps them (`project:team/api`) brings them.
    {
      ...base,
      id: 1050,
      iid: 50,
      projectId: 1,
      title: "Paginate the orders export",
      sourceBranch: "orders-export-pages",
      author: "bob",
      reviewers: ["alice"],
      labels: ["RFR", "backend"],
      changes: 4,
      lines: { additions: 61, deletions: 12 },
      pipeline: success(5010),
      createdAt: ago(20),
      updatedAt: ago(3),
    },
    {
      ...base,
      id: 1051,
      iid: 51,
      projectId: 1,
      title: "Draft: Move the invoices to the new queue",
      sourceBranch: "invoices-queue",
      author: "alice",
      reviewers: ["bob"],
      labels: ["backend"],
      draft: true,
      changes: 7,
      lines: { additions: 130, deletions: 40 },
      pipeline: success(5011),
      createdAt: ago(10),
      updatedAt: ago(2),
    },
  ]
  return {
    version: 1,
    down: false,
    me: ME,
    token: FAKE_TOKEN,
    scopes: ["read_api", "api"],
    expiresAt: new Date(now + 90 * 24 * HOUR).toISOString().slice(0, 10),
    users: {
      [ME]: "Camille Martin",
      alice: "Alice Durand",
      bob: "Bob Petit",
      sa_review_bot: "Review bot",
    },
    labelColors: {
      RFR: "#428bca",
      backend: "#7f8c8d",
      docs: "#a8d695",
      frontend: "#d9a6ff",
    },
    projects: [
      { id: 1, path: "team/api" },
      // Its merge requests go to `develop`: those into `main` are not into its default branch.
      { id: 2, path: "team/web", defaultBranch: "develop" },
    ],
    mergeRequests,
    nextId: 9000,
  }
}

/**
 * The `index`-th merge request the cue `many` makes (from 0): mine, in `team/api`, opened at `at`,
 * with no pipeline, no thread and no reviewer, numbered apart from those of `initialWorld`.
 */
export const madeMergeRequest = (index: number, at: string): FakeMergeRequest => ({
  id: 20_000 + index,
  iid: 1000 + index,
  projectId: 1,
  title: `Made change ${index + 1}`,
  description: "",
  state: "opened",
  sourceBranch: `made-change-${index + 1}`,
  targetBranch: "main",
  author: ME,
  assignees: [],
  reviewers: [],
  labels: [],
  draft: false,
  hasConflicts: false,
  pipeline: null,
  jobs: [],
  approvalsRequired: 1,
  approvedBy: [],
  discussions: [],
  createdAt: at,
  updatedAt: at,
})
