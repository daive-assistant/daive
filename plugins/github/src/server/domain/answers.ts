import { Schema } from "effect"

/**
 * What GitHub answers to the queries of `queries.ts`, as far as the plugin reads it. An answer may
 * be partial (data beside errors): whatever GitHub may refuse apart is `null` here.
 */

const Text = Schema.String
const Maybe = <S extends Schema.Top>(schema: S) => Schema.NullOr(schema)

/** A list, whose nodes GitHub may refuse one by one. */
const Nodes = <S extends Schema.Top>(node: S) =>
  Schema.NullOr(Schema.Struct({ nodes: Schema.NullOr(Schema.Array(Schema.NullOr(node))) }))
const Counted = <S extends Schema.Top>(node: S) =>
  Schema.NullOr(
    Schema.Struct({
      totalCount: Schema.Number,
      nodes: Schema.NullOr(Schema.Array(Schema.NullOr(node))),
    }),
  )

export const Actor = Schema.Struct({
  __typename: Text,
  login: Text,
  avatarUrl: Schema.optionalKey(Maybe(Text)),
  name: Schema.optionalKey(Maybe(Text)),
})
export type Actor = typeof Actor.Type

const Link = Schema.Struct({
  id: Text,
  number: Schema.Number,
  title: Text,
  url: Text,
  state: Text,
  repository: Schema.Struct({ nameWithOwner: Text }),
})
export type AnsweredLink = typeof Link.Type

const Label = Schema.Struct({ name: Text, color: Text })
const Milestone = Maybe(Schema.Struct({ title: Text, url: Maybe(Text) }))

const Comment = Schema.Struct({
  id: Text,
  databaseId: Maybe(Schema.Number),
  body: Text,
  createdAt: Text,
  lastEditedAt: Maybe(Text),
  url: Text,
  author: Maybe(Actor),
})
export type AnsweredComment = typeof Comment.Type

const CheckRun = Schema.Struct({
  __typename: Schema.Literal("CheckRun"),
  id: Text,
  name: Text,
  status: Text,
  conclusion: Maybe(Text),
  detailsUrl: Maybe(Text),
  startedAt: Maybe(Text),
  completedAt: Maybe(Text),
  isRequired: Maybe(Schema.Boolean),
  checkSuite: Maybe(
    Schema.Struct({
      app: Maybe(Schema.Struct({ name: Text })),
      workflowRun: Maybe(
        Schema.Struct({
          databaseId: Maybe(Schema.Number),
          workflow: Schema.Struct({ name: Text }),
        }),
      ),
    }),
  ),
})
const StatusContext = Schema.Struct({
  __typename: Schema.Literal("StatusContext"),
  id: Text,
  context: Text,
  state: Text,
  targetUrl: Maybe(Text),
  description: Maybe(Text),
  createdAt: Text,
  isRequired: Maybe(Schema.Boolean),
})
export type AnsweredCheck = typeof CheckRun.Type | typeof StatusContext.Type

const Rollup = Maybe(
  Schema.Struct({
    state: Text,
    contexts: Counted(Schema.Union([CheckRun, StatusContext])),
  }),
)

const Review = Schema.Struct({ state: Text, author: Maybe(Actor) })

const RequestedReviewer = Schema.Struct({
  __typename: Text,
  login: Schema.optionalKey(Text),
  name: Schema.optionalKey(Maybe(Text)),
  avatarUrl: Schema.optionalKey(Maybe(Text)),
  slug: Schema.optionalKey(Text),
  teamName: Schema.optionalKey(Text),
  organization: Schema.optionalKey(Schema.Struct({ login: Text })),
})
export type AnsweredReviewer = typeof RequestedReviewer.Type

/** A pull request, whole. */
export const AnsweredPullRequest = Schema.Struct({
  __typename: Schema.Literal("PullRequest"),
  id: Text,
  number: Schema.Number,
  title: Text,
  url: Text,
  state: Text,
  isDraft: Schema.Boolean,
  mergeable: Text,
  mergeStateStatus: Text,
  reviewDecision: Maybe(Text),
  body: Text,
  createdAt: Text,
  updatedAt: Text,
  mergedAt: Maybe(Text),
  closedAt: Maybe(Text),
  headRefName: Text,
  baseRefName: Text,
  headRefOid: Text,
  isCrossRepository: Schema.Boolean,
  additions: Schema.Number,
  deletions: Schema.Number,
  changedFiles: Schema.Number,
  author: Maybe(Actor),
  mergedBy: Maybe(Actor),
  repository: Schema.Struct({
    id: Text,
    nameWithOwner: Text,
    isPrivate: Schema.Boolean,
    defaultBranchRef: Maybe(Schema.Struct({ name: Text })),
  }),
  baseRef: Maybe(
    Schema.Struct({
      refUpdateRule: Maybe(Schema.Struct({ requiredApprovingReviewCount: Maybe(Schema.Number) })),
    }),
  ),
  autoMergeRequest: Maybe(Schema.Struct({ enabledAt: Maybe(Text) })),
  milestone: Milestone,
  labels: Nodes(Label),
  assignees: Nodes(Actor),
  reviewRequests: Nodes(Schema.Struct({ requestedReviewer: Maybe(RequestedReviewer) })),
  latestOpinionatedReviews: Nodes(Review),
  latestReviews: Nodes(Review),
  reviews: Counted(
    Schema.Struct({
      id: Text,
      state: Text,
      body: Text,
      submittedAt: Maybe(Text),
      url: Text,
      author: Maybe(Actor),
    }),
  ),
  comments: Counted(Comment),
  reviewThreads: Counted(
    Schema.Struct({
      id: Text,
      isResolved: Schema.Boolean,
      isOutdated: Schema.Boolean,
      path: Text,
      line: Maybe(Schema.Number),
      originalLine: Maybe(Schema.Number),
      diffSide: Text,
      resolvedBy: Maybe(Actor),
      comments: Counted(Schema.Struct({ ...Comment.fields, state: Text })),
    }),
  ),
  closingIssuesReferences: Nodes(Link),
  commits: Counted(
    Schema.Struct({
      commit: Schema.Struct({
        oid: Text,
        author: Maybe(Schema.Struct({ user: Maybe(Schema.Struct({ login: Text })) })),
        statusCheckRollup: Rollup,
      }),
    }),
  ),
})
export type AnsweredPullRequest = typeof AnsweredPullRequest.Type

/** The comments of an issue: whole on its page, who wrote the last one alone in a search. */
const IssueComments = Counted(
  Schema.Struct({
    id: Schema.optionalKey(Text),
    databaseId: Schema.optionalKey(Maybe(Schema.Number)),
    body: Schema.optionalKey(Text),
    createdAt: Schema.optionalKey(Text),
    lastEditedAt: Schema.optionalKey(Maybe(Text)),
    url: Schema.optionalKey(Text),
    author: Maybe(Actor),
  }),
)

/** An issue, whole. What an older server does not know is absent. */
export const AnsweredIssue = Schema.Struct({
  id: Text,
  number: Schema.Number,
  title: Text,
  url: Text,
  issueState: Text,
  stateReason: Maybe(Text),
  body: Text,
  createdAt: Text,
  updatedAt: Text,
  closedAt: Maybe(Text),
  author: Maybe(Actor),
  repository: Schema.Struct({ id: Text, nameWithOwner: Text, isPrivate: Schema.Boolean }),
  assignees: Nodes(Actor),
  labels: Nodes(Label),
  milestone: Milestone,
  comments: IssueComments,
  issueType: Schema.optionalKey(Maybe(Schema.Struct({ name: Text }))),
  parent: Schema.optionalKey(Maybe(Link)),
  subIssuesSummary: Schema.optionalKey(
    Maybe(Schema.Struct({ total: Schema.Number, completed: Schema.Number })),
  ),
  blockedBy: Schema.optionalKey(Nodes(Link)),
  closedByPullRequestsReferences: Schema.optionalKey(Nodes(Link)),
})
export type AnsweredIssue = typeof AnsweredIssue.Type

/** A pull request or an issue; anything else GitHub names by an id reads as neither. */
const Item = Schema.Union([
  AnsweredPullRequest,
  Schema.Struct({ __typename: Schema.Literal("Issue"), ...AnsweredIssue.fields }),
  Schema.Struct({ __typename: Text }),
])
export type AnsweredItem = typeof Item.Type

export const ViewerAnswer = Schema.Struct({
  viewer: Schema.Struct({ login: Text, name: Maybe(Text), avatarUrl: Text }),
})

export const ItemAnswer = Schema.Struct({ node: Maybe(Item) })
export const ItemByReferenceAnswer = Schema.Struct({
  repository: Maybe(Schema.Struct({ issueOrPullRequest: Maybe(Item) })),
})

/** What a search says of a pull request: what tells whether it moved. */
export const Glimpse = Schema.Struct({
  id: Text,
  updatedAt: Text,
  headRefOid: Text,
  isDraft: Schema.Boolean,
  mergeable: Text,
  mergeStateStatus: Text,
  reviewDecision: Maybe(Text),
  reviewThreads: Counted(Schema.Struct({ isResolved: Schema.Boolean })),
  commits: Nodes(
    Schema.Struct({
      commit: Schema.Struct({ statusCheckRollup: Maybe(Schema.Struct({ state: Text })) }),
    }),
  ),
})
export type Glimpse = typeof Glimpse.Type

const searchOf = <S extends Schema.Top>(node: S) =>
  Schema.Struct({
    search: Schema.Struct({
      issueCount: Schema.Number,
      pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean, endCursor: Maybe(Text) }),
      nodes: Maybe(Schema.Array(Maybe(node))),
    }),
  })
export const PullRequestsFound = searchOf(Glimpse)
export const IssuesFound = searchOf(AnsweredIssue)

// ——— REST ———

/** A commit of a pull request (`/pulls/:number/commits`). */
export const RestCommits = Schema.Array(
  Schema.Struct({
    sha: Text,
    html_url: Schema.optionalKey(Maybe(Text)),
    commit: Schema.Struct({
      message: Text,
      author: Maybe(
        Schema.Struct({
          name: Schema.optionalKey(Maybe(Text)),
          date: Schema.optionalKey(Maybe(Text)),
        }),
      ),
    }),
  }),
)
export type RestCommits = typeof RestCommits.Type

/** A file a pull request changes (`/pulls/:number/files`); no `patch` for a binary or a large one. */
export const RestFiles = Schema.Array(
  Schema.Struct({
    filename: Text,
    previous_filename: Schema.optionalKey(Text),
    status: Text,
    additions: Schema.Number,
    deletions: Schema.Number,
    patch: Schema.optionalKey(Text),
  }),
)
export type RestFiles = typeof RestFiles.Type

/** The runs of GitHub Actions on a commit, and the jobs of one (a token that reads no check). */
export const RestRuns = Schema.Struct({
  total_count: Schema.Number,
  workflow_runs: Schema.Array(Schema.Struct({ id: Schema.Number, name: Maybe(Text) })),
})
export const RestJobs = Schema.Struct({
  total_count: Schema.Number,
  jobs: Schema.Array(
    Schema.Struct({
      id: Schema.Number,
      name: Text,
      status: Text,
      conclusion: Maybe(Text),
      html_url: Schema.optionalKey(Maybe(Text)),
      started_at: Schema.optionalKey(Maybe(Text)),
      completed_at: Schema.optionalKey(Maybe(Text)),
    }),
  ),
})

/** The statuses other apps posted on a commit, the latest of each. */
export const RestStatus = Schema.Struct({
  total_count: Schema.Number,
  statuses: Schema.Array(
    Schema.Struct({
      id: Schema.Number,
      context: Text,
      state: Text,
      description: Schema.optionalKey(Maybe(Text)),
      target_url: Schema.optionalKey(Maybe(Text)),
      created_at: Text,
    }),
  ),
})

/** A label of a repository. */
export const RestLabel = Schema.Struct({ name: Text })

// ——— What a write gives back ———

/** A review, or a comment: its page. A draft has one too, which I alone can open. */
export const RestWritten = Schema.Struct({ id: Schema.Number, html_url: Text })
/** The labels an issue or a pull request has once some were added or removed. */
export const RestLabels = Schema.Array(RestLabel)
/** Whose review is awaited once some were asked. */
export const RestRequested = Schema.Struct({
  requested_reviewers: Schema.optionalKey(Maybe(Schema.Array(Schema.Struct({ login: Text })))),
  requested_teams: Schema.optionalKey(Maybe(Schema.Array(Schema.Struct({ slug: Text })))),
})
/** Who an issue or a pull request is assigned to. */
export const RestAssigned = Schema.Struct({
  assignees: Schema.optionalKey(Maybe(Schema.Array(Schema.Struct({ login: Text })))),
})
/** An issue or a pull request whose description or state was written. */
export const RestUpdated = Schema.Struct({ html_url: Text, state: Text })
/** An answer with nothing to read. */
export const RestNothing = Schema.Unknown
/** A thread once it was resolved. */
export const Resolved = Schema.Struct({
  resolveReviewThread: Maybe(
    Schema.Struct({ thread: Maybe(Schema.Struct({ id: Text, isResolved: Schema.Boolean })) }),
  ),
})
