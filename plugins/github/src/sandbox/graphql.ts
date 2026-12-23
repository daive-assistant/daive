import type { FakeAnswer, FakeRequest } from "./fake.ts"
import {
  type FakeCheck,
  type FakeIssue,
  type FakeNote,
  type FakePull,
  type FakeReview,
  type FakeWorld,
  headOf,
  issueIdOf,
  pullIdOf,
  repositoryIdOf,
} from "./state.ts"

/**
 * The fake GitHub's GraphQL API, with no GraphQL library: the plugin's five reads and its one
 * mutation, recognized by `operationName`, each answered with every field the plugin knows, whatever
 * it asked. Any other operation is refused. Pure.
 */

const pageOf = (
  origin: string,
  kind: "pull" | "issues",
  item: Pick<FakePull, "repository" | "number">,
) => `${origin}/${item.repository}/${kind}/${item.number}`

/** An account, as GitHub gives it: an app's login is said without `[bot]`. */
const actorOf = (world: FakeWorld, login: string) =>
  login.endsWith("[bot]")
    ? { __typename: "Bot", login: login.slice(0, -5), avatarUrl: null }
    : // No picture: the browser would fetch it from elsewhere. The initials show.
      { __typename: "User", login, avatarUrl: null, name: world.users[login] ?? null }

const labelsOf = (world: FakeWorld, names: ReadonlyArray<string>) => ({
  nodes: names.map((name) => ({ name, color: world.labels[name] ?? "ededed" })),
})

const milestoneOf = (origin: string, repository: string, title: string | null) =>
  title === null ? null : { title, url: `${origin}/${repository}/milestone/1` }

const commentOf = (world: FakeWorld, note: FakeNote, url: string) => ({
  id: `C_${note.id}`,
  databaseId: note.id,
  body: note.body,
  createdAt: note.at,
  lastEditedAt: null,
  url,
  author: actorOf(world, note.author),
})

const counted = <A>(nodes: ReadonlyArray<A>, kept: ReadonlyArray<A> = nodes) => ({
  totalCount: nodes.length,
  nodes: kept,
})

const linkOf = (origin: string, kind: "pull" | "issues", item: FakePull | FakeIssue) => ({
  id: "branch" in item ? pullIdOf(item) : issueIdOf(item),
  number: item.number,
  title: item.title,
  url: pageOf(origin, kind, item),
  state: item.state,
  repository: { nameWithOwner: item.repository },
})

const CONCLUSIONS = { success: "SUCCESS", failure: "FAILURE", skipped: "SKIPPED" } as const

const checkNodeOf = (origin: string, pull: FakePull, check: FakeCheck) => {
  const id = `${pullIdOf(pull)}_${check.name}`
  const over = check.status !== "running" && check.status !== "queued"
  return check.workflow === null
    ? {
        __typename: "StatusContext",
        id: `SC_${id}`,
        context: check.name,
        state: over ? CONCLUSIONS[check.status] : "PENDING",
        targetUrl: null,
        description: null,
        createdAt: check.endedAt ?? check.startedAt,
        isRequired: check.required,
      }
    : {
        __typename: "CheckRun",
        id: `CR_${id}`,
        name: check.name,
        status: over ? "COMPLETED" : check.status === "running" ? "IN_PROGRESS" : "QUEUED",
        conclusion: over ? CONCLUSIONS[check.status] : null,
        detailsUrl: `${origin}/${pull.repository}/actions/runs/${pull.runId}`,
        startedAt: check.startedAt,
        completedAt: check.endedAt,
        isRequired: check.required,
        checkSuite: {
          app: { name: "GitHub Actions" },
          workflowRun: { databaseId: pull.runId, workflow: { name: check.workflow } },
        },
      }
}

const rollupOf = (pull: FakePull) =>
  pull.checks.length === 0
    ? null
    : pull.checks.some((one) => one.status === "failure")
      ? "FAILURE"
      : pull.checks.some((one) => one.endedAt === null)
        ? "PENDING"
        : "SUCCESS"

/** The last review of each person, of those `kept`. */
const latestOf = (pull: FakePull, kept: (review: FakeReview) => boolean) => [
  ...new Map(pull.reviews.filter(kept).map((one) => [one.author, one])).values(),
]
const opinionsOf = (pull: FakePull) =>
  latestOf(pull, (one) => one.state !== "COMMENTED" && one.state !== "PENDING")

const approvalsOf = (world: FakeWorld, pull: FakePull) => {
  const held = world.repositories.find((one) => one.name === pull.repository)
  return held === undefined || held.defaultBranch !== pull.base ? 0 : held.approvals
}

/** What the rules of its branch say of its reviews; `null` without any. */
const decisionOf = (world: FakeWorld, pull: FakePull) => {
  const opinions = opinionsOf(pull)
  if (opinions.some((one) => one.state === "CHANGES_REQUESTED")) return "CHANGES_REQUESTED"
  const required = approvalsOf(world, pull)
  if (required === 0) return null
  return opinions.filter((one) => one.state === "APPROVED").length >= required
    ? "APPROVED"
    : "REVIEW_REQUIRED"
}

/** Whether GitHub lets it be merged: it no longer says once it is over. */
const mergeOf = (world: FakeWorld, pull: FakePull) => {
  if (pull.state !== "OPEN") return { mergeable: "UNKNOWN", mergeStateStatus: "UNKNOWN" }
  if (pull.conflicts) return { mergeable: "CONFLICTING", mergeStateStatus: "DIRTY" }
  const decision = decisionOf(world, pull)
  const passes = (one: FakeCheck) => one.status === "success" || one.status === "skipped"
  const status = pull.draft
    ? "DRAFT"
    : decision === "CHANGES_REQUESTED" ||
        decision === "REVIEW_REQUIRED" ||
        pull.checks.some((one) => one.required && !passes(one))
      ? "BLOCKED"
      : pull.checks.some((one) => !passes(one))
        ? "UNSTABLE"
        : "CLEAN"
  return { mergeable: "MERGEABLE", mergeStateStatus: status }
}

/** The number of comments GitHub gives of a list: the last ones, or a thread's first. */
const AT_ONCE = 50

const repositoryOf = (world: FakeWorld, name: string) => ({
  id: repositoryIdOf(name),
  nameWithOwner: name,
  isPrivate: world.repositories.find((one) => one.name === name)?.private ?? true,
})

const pullNodeOf = (world: FakeWorld, origin: string, pull: FakePull) => {
  const url = pageOf(origin, "pull", pull)
  const required = approvalsOf(world, pull)
  const sum = (key: "additions" | "deletions") =>
    pull.files.reduce((total, file) => total + file[key], 0)
  const reviews = pull.reviews.map((one) => ({
    id: `PRR_${one.id}`,
    state: one.state,
    body: one.body,
    submittedAt: one.state === "PENDING" ? null : one.at,
    url: `${url}#pullrequestreview-${one.id}`,
    author: actorOf(world, one.author),
  }))
  const comments = pull.comments.map((one) =>
    commentOf(world, one, `${url}#issuecomment-${one.id}`),
  )
  const brief = (one: FakeReview) => ({ state: one.state, author: actorOf(world, one.author) })
  const [head] = pull.commits
  return {
    __typename: "PullRequest",
    id: pullIdOf(pull),
    number: pull.number,
    title: pull.title,
    url,
    state: pull.state,
    isDraft: pull.draft,
    ...mergeOf(world, pull),
    reviewDecision: decisionOf(world, pull),
    body: pull.body,
    createdAt: pull.createdAt,
    updatedAt: pull.updatedAt,
    mergedAt: pull.state === "MERGED" ? pull.closedAt : null,
    closedAt: pull.closedAt,
    headRefName: pull.branch,
    baseRefName: pull.base,
    headRefOid: headOf(pull),
    isCrossRepository: pull.fork,
    additions: sum("additions"),
    deletions: sum("deletions"),
    changedFiles: pull.files.length,
    author: actorOf(world, pull.author),
    mergedBy: pull.mergedBy === null ? null : actorOf(world, pull.mergedBy),
    repository: {
      ...repositoryOf(world, pull.repository),
      defaultBranchRef: {
        name:
          world.repositories.find((one) => one.name === pull.repository)?.defaultBranch ?? "main",
      },
    },
    baseRef: {
      refUpdateRule: required === 0 ? null : { requiredApprovingReviewCount: required },
    },
    autoMergeRequest: null,
    milestone: milestoneOf(origin, pull.repository, pull.milestone),
    labels: labelsOf(world, pull.labels),
    assignees: { nodes: pull.assignees.map((one) => actorOf(world, one)) },
    reviewRequests: {
      nodes: pull.requested.map((one) => {
        const [organization = "", slug] = one.split("/")
        return {
          requestedReviewer:
            slug === undefined
              ? actorOf(world, one)
              : { __typename: "Team", slug, teamName: slug, organization: { login: organization } },
        }
      }),
    },
    latestOpinionatedReviews: { nodes: opinionsOf(pull).map(brief) },
    latestReviews: { nodes: latestOf(pull, (one) => one.state !== "PENDING").map(brief) },
    reviews: counted(reviews, reviews.slice(-AT_ONCE)),
    comments: counted(comments, comments.slice(-AT_ONCE)),
    closingIssuesReferences: {
      nodes: world.issues
        .filter((one) => pull.closes.includes(`${one.repository}#${one.number}`))
        .map((one) => linkOf(origin, "issues", one)),
    },
    commits: {
      totalCount: pull.commits.length,
      nodes: [
        {
          commit: {
            oid: headOf(pull),
            author: head === undefined ? null : { user: { login: head.author } },
            statusCheckRollup:
              pull.checks.length === 0
                ? null
                : {
                    state: rollupOf(pull),
                    contexts: counted(pull.checks.map((one) => checkNodeOf(origin, pull, one))),
                  },
          },
        },
      ],
    },
  }
}

/** A whole pull request, its threads as GitHub gives them. */
const wholePullOf = (world: FakeWorld, origin: string, pull: FakePull) => {
  const node = pullNodeOf(world, origin, pull)
  const url = pageOf(origin, "pull", pull)
  return {
    ...node,
    reviewThreads: counted(
      pull.threads.map((one) => ({
        id: one.id,
        isResolved: one.resolvedBy !== null,
        isOutdated: one.outdated ?? false,
        path: one.path,
        line: one.outdated === true ? null : one.line,
        originalLine: one.line,
        diffSide: "RIGHT",
        resolvedBy: one.resolvedBy === null ? null : actorOf(world, one.resolvedBy),
        comments: counted(
          one.notes.map((note) => ({
            ...commentOf(world, note, `${url}#discussion_r${note.id}`),
            state: one.pending === true ? "PENDING" : "SUBMITTED",
          })),
        ),
      })),
    ),
  }
}

const issueNodeOf = (world: FakeWorld, origin: string, issue: FakeIssue, bare: boolean) => {
  const url = pageOf(origin, "issues", issue)
  const reference = `${issue.repository}#${issue.number}`
  const named = (references: ReadonlyArray<string>) =>
    world.issues.filter((one) => references.includes(`${one.repository}#${one.number}`))
  const parts = world.issues.filter((one) => one.parent === reference)
  const [parent] = named(issue.parent === null ? [] : [issue.parent])
  const comments = issue.comments.map((one) =>
    commentOf(world, one, `${url}#issuecomment-${one.id}`),
  )
  return {
    __typename: "Issue",
    id: issueIdOf(issue),
    number: issue.number,
    title: issue.title,
    url,
    issueState: issue.state,
    stateReason: issue.reason,
    body: issue.body,
    createdAt: issue.createdAt,
    updatedAt: issue.updatedAt,
    closedAt: issue.closedAt,
    author: actorOf(world, issue.author),
    repository: repositoryOf(world, issue.repository),
    assignees: { nodes: issue.assignees.map((one) => actorOf(world, one)) },
    labels: labelsOf(world, issue.labels),
    milestone: milestoneOf(origin, issue.repository, issue.milestone),
    comments: counted(comments, comments.slice(-AT_ONCE)),
    ...(bare
      ? {}
      : {
          issueType: issue.type === null ? null : { name: issue.type },
          parent: parent === undefined ? null : linkOf(origin, "issues", parent),
          subIssuesSummary: {
            total: parts.length,
            completed: parts.filter((one) => one.state === "CLOSED").length,
          },
          blockedBy: { nodes: named(issue.blockedBy).map((one) => linkOf(origin, "issues", one)) },
          closedByPullRequestsReferences: {
            nodes: world.pulls
              .filter((one) => one.closes.includes(reference))
              .map((one) => linkOf(origin, "pull", one)),
          },
        }),
  }
}

// ——— The searches ———

/** A search's words: `repo:acme/api`, `-label:"needs work"`, a word. */
const wordsOf = (search: string) =>
  [...search.matchAll(/(-?)(?:([a-z-]+):)?("[^"]*"|[^\s"]+)/g)].map(
    ([, not, name, value = ""]) => ({
      not: not === "-",
      name: name ?? null,
      value: value.replaceAll('"', ""),
    }),
  )

/** Whether `item` passes a word of a search; one it does not know is refused, not left out. */
const passes = (
  world: FakeWorld,
  item: FakePull | FakeIssue,
  name: string | null,
  value: string,
): boolean => {
  const login = value === "@me" ? world.me : value
  const pull = "branch" in item ? item : null
  switch (name) {
    case null:
      return `${item.title} ${item.body}`.toLowerCase().includes(value.toLowerCase())
    case "is":
      return value === "pr"
        ? pull !== null
        : value === "issue"
          ? pull === null
          : value === "open" && item.state === "OPEN"
    case "archived":
      return value === "false"
    case "sort":
      return true
    case "author":
      return item.author === login
    case "assignee":
      return item.assignees.includes(login)
    case "review-requested":
      // Asked of me, or of a team I am in.
      return (
        pull?.requested.some(
          (one) => one === login || world.teams[one]?.includes(login) === true,
        ) ?? false
      )
    case "team-review-requested":
      return pull?.requested.includes(value) ?? false
    case "reviewed-by":
      return pull?.reviews.some((one) => one.author === login && one.state !== "PENDING") ?? false
    case "repo":
      return item.repository.toLowerCase() === value.toLowerCase()
    case "org":
    case "user":
      return item.repository.toLowerCase().startsWith(`${value.toLowerCase()}/`)
    case "label":
      return item.labels.some((one) => one.toLowerCase() === value.toLowerCase())
    case "draft":
      return pull !== null && pull.draft === (value === "true")
    default:
      throw new Error(`The fake GitHub does not know the qualifier ${name}:`)
  }
}

/** What a search answers; a node of a repository that refuses the token is `null`, with an error. */
const searchOf = <I extends FakePull | FakeIssue>(
  world: FakeWorld,
  items: ReadonlyArray<I>,
  variables: Readonly<Record<string, unknown>>,
  node: (item: I) => unknown,
): { readonly data: unknown; readonly errors?: ReadonlyArray<unknown> } => {
  const words = wordsOf(String(variables.query ?? ""))
  const found = items
    .filter((item) =>
      words.every(({ not, name, value }) => passes(world, item, name, value) !== not),
    )
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const from = Number(variables.after ?? 0)
  const to = from + Number(variables.first)
  const slice = found.slice(from, to)
  const isRefused = (item: I) =>
    world.repositories.find((one) => one.name === item.repository)?.refused === true
  const errors = slice.flatMap((item, index) =>
    isRefused(item)
      ? [
          {
            type: "FORBIDDEN",
            path: ["search", "nodes", index],
            message: "Resource protected by organization SAML enforcement.",
          },
        ]
      : [],
  )
  return {
    data: {
      search: {
        issueCount: found.length,
        pageInfo: { hasNextPage: to < found.length, endCursor: String(Math.min(to, found.length)) },
        nodes: slice.map((item) => (isRefused(item) ? null : node(item))),
      },
    },
    ...(errors.length === 0 ? {} : { errors }),
  }
}

/** A pull request without its checks, and the error that says so: a fine-grained token's. */
const withoutChecks = (whole: ReturnType<typeof wholePullOf>, path: ReadonlyArray<string>) => ({
  node: {
    ...whole,
    commits: {
      ...whole.commits,
      nodes: whole.commits.nodes.map(({ commit }) => ({
        commit: { ...commit, statusCheckRollup: null },
      })),
    },
  },
  errors: [
    {
      type: "FORBIDDEN",
      path: [...path, "commits", "nodes", 0, "commit", "statusCheckRollup"],
      message: "Resource not accessible by personal access token",
    },
  ],
})

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}

/** What GitHub answers `request`, whose points are not spent. */
export const answerGraphQL = (
  world: FakeWorld,
  origin: string,
  request: FakeRequest,
): FakeAnswer => {
  const body = record(request.body)
  const query = String(body.query ?? "")
  const variables = record(body.variables)
  const ok = (answered: unknown): FakeAnswer => ({ status: 200, body: answered })
  const bare = !query.includes("issueType")
  if (world.older && !bare) {
    return ok({
      errors: [
        { extensions: { code: "undefinedField" }, message: "Field 'issueType' doesn't exist" },
      ],
    })
  }
  /** The pull request or the issue found, at `path` of the answer. */
  const itemOf = (
    found: FakePull | FakeIssue | undefined,
    path: ReadonlyArray<string>,
    wrap: (node: unknown) => unknown,
  ) => {
    if (found === undefined) {
      return ok({
        data: wrap(null),
        errors: [{ type: "NOT_FOUND", path, message: "Could not resolve to a node" }],
      })
    }
    if (!("branch" in found)) return ok({ data: wrap(issueNodeOf(world, origin, found, bare)) })
    const whole = wholePullOf(world, origin, found)
    if (!world.fineGrained || found.checks.length === 0) return ok({ data: wrap(whole) })
    const { node, errors } = withoutChecks(whole, path)
    return ok({ data: wrap(node), errors })
  }
  switch (body.operationName) {
    case "Viewer":
      return ok({
        data: { viewer: { login: world.me, name: world.users[world.me] ?? null, avatarUrl: "" } },
      })
    case "SearchPullRequests":
      return ok(
        searchOf(world, world.pulls, variables, (pull) => ({
          ...pullNodeOf(world, origin, pull),
          reviewThreads: counted(
            pull.threads.map((one) => ({ isResolved: one.resolvedBy !== null })),
          ),
        })),
      )
    case "SearchIssues":
      return ok(
        searchOf(world, world.issues, variables, (issue) => {
          const node = issueNodeOf(world, origin, issue, bare)
          return {
            ...node,
            comments: {
              ...node.comments,
              nodes: node.comments.nodes.slice(-1).map(({ author }) => ({ author })),
            },
          }
        }),
      )
    case "Item": {
      const id = variables.id
      return itemOf(
        world.pulls.find((one) => pullIdOf(one) === id) ??
          world.issues.find((one) => issueIdOf(one) === id),
        ["node"],
        (node) => ({ node }),
      )
    }
    case "ItemByReference": {
      const name = `${variables.owner}/${variables.name}`.toLowerCase()
      const is = (one: FakePull | FakeIssue) =>
        one.repository.toLowerCase() === name && one.number === variables.number
      return itemOf(
        world.pulls.find(is) ?? world.issues.find(is),
        ["repository", "issueOrPullRequest"],
        (issueOrPullRequest) => ({ repository: { issueOrPullRequest } }),
      )
    }
    case "ResolveReviewThread": {
      const pull = world.pulls.find((one) =>
        one.threads.some((thread) => thread.id === variables.threadId),
      )
      if (pull === undefined) {
        return ok({ data: null, errors: [{ type: "NOT_FOUND", message: "Could not resolve" }] })
      }
      const threads = pull.threads.map((one) =>
        one.id === variables.threadId ? { ...one, resolvedBy: world.me } : one,
      )
      return {
        ...ok({
          data: {
            resolveReviewThread: { thread: { id: variables.threadId, isResolved: true } },
          },
        }),
        world: {
          ...world,
          pulls: world.pulls.map((one) => (one === pull ? { ...one, threads } : one)),
        },
        write: {
          kind: "pull_request.resolve",
          entity: { kind: "pull_request", id: pullIdOf(pull) },
          body: variables,
        },
      }
    }
    default:
      return ok({ errors: [{ message: "The fake GitHub does not know this operation." }] })
  }
}
