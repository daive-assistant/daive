import type { FakeCheck, FakeIssue, FakePull, FakeReview, FakeThread, FakeWorld } from "./state.ts"
import { shaOf } from "./state.ts"

/** The token the sandbox saves in the settings and the fake accepts: made up, never a real one. */
export const FAKE_TOKEN = "sandbox-fake-github-token"

/** The person the token is: the sandbox's "me". */
export const ME = "camille"

/** The repository with a workspace in the sandbox, whose branches are on its remote. */
export const API = "acme/api"
const WEB = "acme/web"

export const HOUR = 3_600_000

/** The branches of `acme/api` on the remote of the sandbox's repository, by pull request. */
export const BRANCHES = {
  42: "fix-login-redirect",
  36: "orders-pagination",
  37: "upgrade-http",
  39: "rotate-tokens",
  43: "catalog-cache",
  45: "typo-in-errors",
  57: "audit-export",
} as const

/** Jobs of GitHub Actions, unless `workflow` is `null`: `required` unless said otherwise. */
export const check = (
  name: string,
  status: FakeCheck["status"],
  at: string,
  more: Partial<FakeCheck> = {},
): FakeCheck => ({
  name,
  workflow: "CI",
  status,
  required: true,
  startedAt: at,
  endedAt:
    status === "running" || status === "queued"
      ? null
      : new Date(Date.parse(at) + (60 + ((name.length * 37) % 200)) * 1000).toISOString(),
  ...more,
})

/** A pull request of mine opened at `at`, with nothing on it; `patch` over it. */
export const pullOf = (
  patch: Partial<FakePull> & Pick<FakePull, "number" | "title">,
  at: string,
): FakePull => {
  const repository = patch.repository ?? API
  const author = patch.author ?? ME
  return {
    repository,
    body: "",
    author,
    assignees: [],
    labels: [],
    milestone: null,
    comments: [],
    createdAt: at,
    updatedAt: at,
    closedAt: null,
    state: "OPEN",
    draft: false,
    conflicts: false,
    fork: false,
    branch: `change-${patch.number}`,
    base: "main",
    requested: [],
    reviews: [],
    threads: [],
    checks: [],
    runId: 700_000 + patch.number,
    commits: [{ sha: shaOf(`${repository}#${patch.number}`), title: patch.title, author, at }],
    files: [{ path: "src/index.js", additions: 12, deletions: 3 }],
    closes: [],
    mergedBy: null,
    ...patch,
  }
}

export const issueOf = (
  patch: Partial<FakeIssue> & Pick<FakeIssue, "number" | "title">,
  at: string,
): FakeIssue => ({
  repository: API,
  body: "",
  author: "alice",
  assignees: [ME],
  labels: [],
  milestone: null,
  comments: [],
  createdAt: at,
  updatedAt: at,
  closedAt: null,
  state: "OPEN",
  reason: null,
  type: null,
  parent: null,
  blockedBy: [],
  ...patch,
})

/**
 * The world of a new sandbox: one pull request per stage, `acme/api#42` (mine, its checks under way,
 * the one the cues move, which closes the issue `acme/api#41`), one from a fork, and those of
 * `acme/web`, a public repository no workspace has.
 */
export const initialWorld = (now: number): FakeWorld => {
  const ago = (hours: number) => new Date(now - hours * HOUR).toISOString()
  let id = 8000
  const note = (author: string, body: string, hours: number) => ({
    id: ++id,
    author,
    body,
    at: ago(hours),
  })
  const review = (
    author: string,
    state: FakeReview["state"],
    hours: number,
    body = "",
  ): FakeReview => ({ id: ++id, author, state, body, at: ago(hours) })
  const thread = (
    path: string,
    line: number,
    notes: FakeThread["notes"],
    resolvedBy: string | null = null,
  ): FakeThread => ({ id: `PRRT_${notes[0]?.id}`, path, line, resolvedBy, notes })
  const green = (hours: number) => [
    check("e2e", "success", ago(hours)),
    check("lint", "success", ago(hours)),
    check("unit", "success", ago(hours)),
  ]
  const pulls: ReadonlyArray<FakePull> = [
    pullOf(
      {
        number: 42,
        title: "Fix login redirect",
        body: "After signing in, people land on the home page instead of the page they asked for.\n\n- Keep the `next` parameter through the login form\n- Redirect to it once signed in\n\nCloses #41.",
        branch: BRANCHES[42],
        closes: ["acme/api#41"],
        checks: [
          check("unit", "success", ago(0.2)),
          check("lint", "success", ago(0.2)),
          check("e2e", "running", ago(0.2)),
          check("size", "success", ago(0.2), { required: false, workflow: null }),
        ],
        commits: [
          "Redirect to next once signed in",
          "Keep the next parameter through the login form",
          "Test the redirect after login",
        ].map((title, index) => ({
          sha: shaOf(`42:${index}`),
          title,
          author: ME,
          at: ago(2 + index * 9),
        })),
        files: [
          { path: "src/login.js", additions: 30, deletions: 10 },
          { path: "src/login.test.js", additions: 8, deletions: 2 },
        ],
        updatedAt: ago(2),
      },
      ago(30),
    ),
    pullOf(
      {
        number: 38,
        title: "Add rate limiting to the public endpoints",
        branch: "rate-limit",
        labels: ["backend"],
        // An optional check fails: told, and it holds nothing back.
        checks: [
          ...green(6),
          check("size", "failure", ago(6), { required: false, workflow: null }),
        ],
        reviews: [review("alice", "APPROVED", 5, "Clean, thanks.")],
        threads: [
          thread(
            "src/limits.js",
            12,
            [
              note("alice", "Should the limit be configurable per client?", 20),
              note(ME, "Done, it reads `RATE_LIMIT` now.", 19),
            ],
            ME,
          ),
        ],
        files: [
          { path: "src/limits.js", additions: 90, deletions: 10 },
          { path: "src/server.js", additions: 30, deletions: 20 },
        ],
        updatedAt: ago(5),
      },
      ago(72),
    ),
    pullOf(
      {
        number: 40,
        title: "Document the health endpoint",
        branch: "docs-health",
        labels: ["docs"],
        requested: ["bob"],
        checks: green(7),
        comments: [note("coverage[bot]", "Coverage: 91 %, unchanged.", 6)],
        files: [{ path: "docs/health.md", additions: 24, deletions: 0 }],
        updatedAt: ago(6),
      },
      ago(10),
    ),
    pullOf(
      {
        number: 36,
        title: "Paginate the orders list",
        body: "The orders list loads every order at once: on a big account it takes seconds.\n\n- [x] Ask the database for one page (`LIMIT`/`OFFSET`)\n- [x] Show the pager under the list\n- [ ] Test the last page\n\nFollows #38.",
        branch: BRANCHES[36],
        labels: ["backend"],
        milestone: "2026.12",
        checks: green(4),
        reviews: [
          review("alice", "APPROVED", 27),
          review("bob", "CHANGES_REQUESTED", 3, "Two things before it goes in."),
        ],
        comments: [note("alice", "Thanks! I'll look at it today.", 30)],
        threads: [
          thread(
            "src/orders.js",
            12,
            [
              note("alice", "Why remove the default sort?", 28),
              note(ME, "The query sorts by `created_at` now: no need twice.", 27),
            ],
            ME,
          ),
          thread("src/orders.js", 27, [
            note(
              "bob",
              "This loads every order before cutting the page: can it ask the database for one page?",
              3,
            ),
          ]),
          thread("src/orders.test.js", 4, [note("bob", "A test for the last page would help.", 3)]),
        ],
        files: [
          { path: "src/orders.js", additions: 60, deletions: 31 },
          { path: "src/orders.test.js", additions: 26, deletions: 10 },
        ],
        updatedAt: ago(3),
      },
      ago(48),
    ),
    pullOf(
      {
        number: 37,
        title: "Upgrade the HTTP framework",
        branch: BRANCHES[37],
        conflicts: true,
        requested: ["bob"],
        checks: green(26),
        files: [{ path: "src/server.js", additions: 412, deletions: 388 }],
        updatedAt: ago(26),
      },
      ago(120),
    ),
    pullOf(
      {
        number: 39,
        title: "Rotate the service tokens",
        branch: BRANCHES[39],
        requested: ["alice"],
        checks: [
          check("e2e", "failure", ago(8)),
          check("lint", "success", ago(8)),
          check("unit", "success", ago(8)),
          check("deploy-preview", "skipped", ago(8), { required: false }),
        ],
        files: [{ path: "src/tokens.js", additions: 70, deletions: 22 }],
        updatedAt: ago(8),
      },
      ago(20),
    ),
    pullOf(
      {
        repository: WEB,
        number: 12,
        title: "Dark mode for the settings page",
        base: "develop",
        branch: "settings-dark-mode",
        draft: true,
        labels: ["frontend"],
        checks: [check("build", "success", ago(1), { required: false })],
        files: [{ path: "src/settings.css", additions: 164, deletions: 57 }],
        updatedAt: ago(1),
      },
      ago(8),
    ),
    pullOf(
      {
        number: 43,
        title: "Cache the product catalog",
        branch: BRANCHES[43],
        author: "alice",
        requested: [ME],
        labels: ["backend"],
        checks: green(4),
        files: [
          { path: "src/cache.js", additions: 40, deletions: 0 },
          { path: "src/index.js", additions: 5, deletions: 6 },
        ],
        updatedAt: ago(4),
      },
      ago(5),
    ),
    pullOf(
      {
        number: 45,
        title: "Fix a typo in the errors",
        body: "I found it while reading the code. Thanks for the project!",
        author: "dana",
        fork: true,
        branch: BRANCHES[45],
        requested: ["acme/backend"],
        checks: green(9),
        files: [{ path: "src/errors.js", additions: 1, deletions: 1 }],
        updatedAt: ago(9),
      },
      ago(9),
    ),
    pullOf(
      {
        number: 35,
        title: "Retry failed webhooks",
        branch: "webhook-retry",
        author: "bob",
        checks: green(10),
        reviews: [review(ME, "COMMENTED", 9)],
        threads: [
          thread("src/webhooks.js", 40, [
            note(ME, "What happens after the last retry? A log line would help.", 9),
          ]),
        ],
        files: [{ path: "src/webhooks.js", additions: 98, deletions: 17 }],
        updatedAt: ago(9),
      },
      ago(50),
    ),
    pullOf(
      {
        repository: WEB,
        number: 9,
        title: "Fix the footer links",
        base: "develop",
        branch: "footer-links",
        author: "alice",
        labels: ["frontend"],
        reviews: [review(ME, "APPROVED", 12)],
        files: [{ path: "src/footer.html", additions: 4, deletions: 4 }],
        updatedAt: ago(12),
      },
      ago(30),
    ),
    // Someone else's, none of my business: only a search that names its repository brings it.
    pullOf(
      {
        number: 50,
        title: "Paginate the orders export",
        branch: "orders-export-pages",
        author: "bob",
        requested: ["alice"],
        checks: green(3),
        updatedAt: ago(3),
      },
      ago(20),
    ),
  ]
  const issues: ReadonlyArray<FakeIssue> = [
    issueOf(
      {
        number: 41,
        title: "Signing in forgets the page I asked for",
        body: "1. Open `/orders` signed out\n2. Sign in\n\nI land on the home page.",
        type: "Bug",
        labels: ["backend"],
        comments: [note("bob", "Same here, since the last release.", 40)],
        updatedAt: ago(30),
      },
      ago(50),
    ),
    issueOf(
      {
        number: 44,
        title: "Exporting the orders of a year times out",
        type: "Bug",
        labels: ["backend"],
        parent: "acme/api#31",
        blockedBy: ["acme/api#46"],
        updatedAt: ago(15),
      },
      ago(60),
    ),
    issueOf(
      {
        number: 46,
        title: "Index the orders by date",
        assignees: ["bob"],
        parent: "acme/api#31",
        updatedAt: ago(16),
      },
      ago(61),
    ),
    issueOf(
      {
        number: 31,
        title: "Orders stay fast on a big account",
        type: "Epic",
        milestone: "2026.12",
        updatedAt: ago(70),
      },
      ago(200),
    ),
    issueOf(
      {
        number: 30,
        title: "Sort the orders by date",
        assignees: ["alice"],
        parent: "acme/api#31",
        state: "CLOSED",
        reason: "COMPLETED",
        closedAt: ago(100),
        updatedAt: ago(100),
      },
      ago(190),
    ),
    issueOf(
      {
        number: 47,
        title: "Say which field is wrong when a request is refused",
        body: "Today the answer is `400 Bad Request`, whatever the field.",
        type: "Feature",
        author: ME,
        comments: [
          note("alice", "The mobile app would use it too.", 22),
          note("bob", "A `field` beside `message` would do.", 21),
        ],
        updatedAt: ago(21),
      },
      ago(25),
    ),
    issueOf(
      {
        repository: WEB,
        number: 20,
        title: "The menu does not open on a small screen",
        type: "Bug",
        labels: ["frontend"],
        updatedAt: ago(33),
      },
      ago(34),
    ),
  ]
  return {
    version: 1,
    down: false,
    points: { left: 4800, resetAt: now + HOUR },
    me: ME,
    token: FAKE_TOKEN,
    fineGrained: false,
    older: false,
    expiresAt: new Date(now + 90 * 24 * HOUR).toISOString(),
    users: {
      [ME]: "Camille Martin",
      alice: "Alice Durand",
      bob: "Bob Petit",
      dana: "Dana Reyes",
      "coverage[bot]": "coverage",
    },
    teams: { "acme/backend": [ME, "bob"] },
    labels: { backend: "7f8c8d", docs: "a8d695", frontend: "d9a6ff", bug: "d73a4a" },
    repositories: [
      { name: API, private: true, defaultBranch: "main", approvals: 1 },
      { name: WEB, private: false, defaultBranch: "develop", approvals: 0 },
    ],
    pulls,
    issues,
    nextId: 9000,
  }
}
