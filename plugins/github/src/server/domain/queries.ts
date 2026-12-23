import type { GraphQLRequest } from "@daive/sdk/server"
import type { Reference } from "../../shared/reference.ts"

/**
 * The five reads of GitHub's GraphQL API, each a constant text whose operation's name says which it
 * is; what varies goes in `variables`. What a read costs is `costOf` (`cost.ts`), bounded by a test.
 * Pure.
 *
 * - `Viewer`: who the token is.
 * - `SearchPullRequests`: what a search finds, with only what says whether a pull request moved.
 * - `SearchIssues`: what a search finds, each issue whole but for its comments.
 * - `Item`: a pull request or an issue whole, by its global id.
 * - `ItemByReference`: the same by `owner/repo#n`, whichever it is.
 */

/** A page of a search, and how many at most: 500 results. */
export const SEARCH_PAGE = 50
export const SEARCH_PAGES = 10

/** Threads, checks and comments read of one pull request or issue: the first (or last) of them. */
export const THREADS_READ = 100
export const CHECKS_READ = 100
export const COMMENTS_READ = 50

const WHO = "fragment Who on Actor { __typename login avatarUrl ... on User { name } }"
const LINK_ISSUE =
  "fragment LinkIssue on Issue { id number title url state repository { nameWithOwner } }"
const LINK_PULL =
  "fragment LinkPull on PullRequest { id number title url state repository { nameWithOwner } }"

/** What a check says; `isRequired` is asked for the pull request being read. */
const checksOf = (which: string) => `statusCheckRollup { state contexts(first: ${CHECKS_READ}) {
  totalCount nodes { __typename
    ... on CheckRun { id name status conclusion detailsUrl startedAt completedAt isRequired(${which})
      checkSuite { app { name } workflowRun { databaseId workflow { name } } } }
    ... on StatusContext { id context state targetUrl description createdAt isRequired(${which}) } } } }`

const pullRequestFields = (which: string) => `fragment Whole on PullRequest {
  id number title url state isDraft mergeable mergeStateStatus reviewDecision body
  createdAt updatedAt mergedAt closedAt headRefName baseRefName headRefOid isCrossRepository
  additions deletions changedFiles
  author { ...Who } mergedBy { ...Who }
  repository { id nameWithOwner isPrivate defaultBranchRef { name } }
  baseRef { refUpdateRule { requiredApprovingReviewCount } }
  autoMergeRequest { enabledAt } milestone { title url }
  labels(first: 50) { nodes { name color } }
  assignees(first: 20) { nodes { ...Who } }
  reviewRequests(first: 50) { nodes { requestedReviewer { __typename
    ... on User { login name avatarUrl } ... on Bot { login avatarUrl } ... on Mannequin { login avatarUrl }
    ... on Team { slug teamName: name organization { login } } } } }
  latestOpinionatedReviews(first: 50) { nodes { state author { ...Who } } }
  latestReviews(first: 50) { nodes { state author { ...Who } } }
  reviews(last: ${COMMENTS_READ}) { totalCount nodes { id state body submittedAt url author { ...Who } } }
  comments(last: ${COMMENTS_READ}) { totalCount nodes { id databaseId body createdAt lastEditedAt url author { ...Who } } }
  reviewThreads(first: ${THREADS_READ}) { totalCount nodes { id isResolved isOutdated path line originalLine diffSide
    resolvedBy { ...Who }
    comments(first: ${COMMENTS_READ}) { totalCount nodes { id databaseId state body createdAt lastEditedAt url author { ...Who } } } } }
  closingIssuesReferences(first: 10) { nodes { ...LinkIssue } }
  commits(last: 1) { totalCount nodes { commit { oid author { user { login } } ${checksOf(which)} } } } }`

/**
 * What GitHub added to issues over time (types, sub-issues, dependencies), which an older server
 * does not know: asked apart (`bare`), so that it can be left out.
 */
const ISSUE_MORE = `issueType { name } parent { ...LinkIssue } subIssuesSummary { total completed }
  blockedBy(first: 20) { nodes { ...LinkIssue } }
  closedByPullRequestsReferences(first: 10, includeClosedPrs: true) { nodes { ...LinkPull } }`

// `state` is another type on an issue and on a pull request, and a text that reads both under one
// name is not valid GraphQL: the issue's has a name of its own.
const issueFields = (comments: string, bare: boolean) => `fragment WholeIssue on Issue {
  id number title url issueState: state stateReason body createdAt updatedAt closedAt
  author { ...Who } repository { id nameWithOwner isPrivate }
  assignees(first: 20) { nodes { ...Who } } labels(first: 50) { nodes { name color } }
  milestone { title url } ${comments}${bare ? "" : `\n  ${ISSUE_MORE}`} }`

const ISSUE_COMMENTS = `comments(last: ${COMMENTS_READ}) { totalCount nodes { id databaseId body createdAt lastEditedAt url author { ...Who } } }`
const ISSUE_LAST_COMMENT = "comments(last: 1) { totalCount nodes { author { ...Who } } }"

/** The fragments an issue's text needs. */
const issueParts = (comments: string, bare: boolean) =>
  [issueFields(comments, bare), ...(bare ? [] : [LINK_ISSUE, LINK_PULL])].join("\n")

export const viewerQuery: GraphQLRequest = {
  operation: "Viewer",
  query: "query Viewer { viewer { login name avatarUrl } }",
}

const SEARCH_PULL_REQUESTS = `query SearchPullRequests($query: String!, $first: Int!, $after: String) {
  search(query: $query, type: ISSUE, first: $first, after: $after) {
    issueCount pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest { id updatedAt headRefOid isDraft mergeable mergeStateStatus reviewDecision
      reviewThreads(first: ${THREADS_READ}) { totalCount nodes { isResolved } }
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } } } }`

/** What the search `search` finds from `after` on, each with what says whether it moved. */
export const searchPullRequestsQuery = (search: string, after: string | null): GraphQLRequest => ({
  operation: "SearchPullRequests",
  query: SEARCH_PULL_REQUESTS,
  variables: { query: search, first: SEARCH_PAGE, after },
})

const searchIssuesText = (bare: boolean) =>
  `query SearchIssues($query: String!, $first: Int!, $after: String) {
  search(query: $query, type: ISSUE, first: $first, after: $after) {
    issueCount pageInfo { hasNextPage endCursor } nodes { ...WholeIssue } } }
${issueParts(ISSUE_LAST_COMMENT, bare)}\n${WHO}`

/** The issues the search `search` finds from `after` on. */
export const searchIssuesQuery = (
  search: string,
  after: string | null,
  bare: boolean,
): GraphQLRequest => ({
  operation: "SearchIssues",
  query: searchIssuesText(bare),
  variables: { query: search, first: SEARCH_PAGE, after },
})

/** The one mutation: resolves a review thread, which REST cannot do. Sent by `writes.ts` alone. */
export const RESOLVE_THREAD =
  "mutation ResolveReviewThread($threadId: ID!) { resolveReviewThread(input: { threadId: $threadId }) { thread { id isResolved } } }"

/** The parts of a query that reads a pull request or an issue whole. */
const itemParts = (which: string, bare: boolean) =>
  [
    pullRequestFields(which),
    issueParts(ISSUE_COMMENTS, bare),
    ...(bare ? [LINK_ISSUE] : []),
    WHO,
  ].join("\n")

/** The pull request or the issue of the global id `id`, whole. */
export const itemQuery = (id: string, bare: boolean): GraphQLRequest => ({
  operation: "Item",
  query: `query Item($id: ID!) { node(id: $id) { __typename ...Whole ...WholeIssue } }
${itemParts("pullRequestId: $id", bare)}`,
  variables: { id },
})

/** The pull request or the issue `ref` names, whole. */
export const itemByReferenceQuery = (ref: Reference, bare: boolean): GraphQLRequest => {
  const [owner = "", name = ""] = ref.repository.split("/")
  return {
    operation: "ItemByReference",
    query: `query ItemByReference($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { issueOrPullRequest(number: $number) { __typename ...Whole ...WholeIssue } } }
${itemParts("pullRequestNumber: $number", bare)}`,
    variables: { owner, name, number: ref.number },
  }
}

/** What Daive adds to a search of the settings, so that it finds what it copies and nothing else. */
export const pullRequestSearchOf = (query: string): string =>
  `${query.trim()} is:pr is:open archived:false sort:updated-desc`
export const issueSearchOf = (query: string): string =>
  `${query.trim()} is:issue is:open archived:false sort:updated-desc`

/** Whether a search finds what is asked of me or of my teams: it says whose review is awaited. */
export const asksMyReview = (query: string): boolean =>
  /(?:^|\s)(?:team-)?review-requested:/i.test(query) &&
  !/(?:^|\s)-(?:team-)?review-requested:/i.test(query)
