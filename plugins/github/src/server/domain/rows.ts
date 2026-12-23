import type { Batch, BatchRow, Row } from "@daive/sdk/server"
import { Option, Schema } from "effect"
import {
  Discussion,
  Issue,
  type IssueItem,
  PullRequest,
  PullRequestChecks,
  PullRequestFacts,
  type PullRequestItem,
} from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import type { IssueRead, PullRequestRead } from "./read.ts"
import { blocksOf, issueStageOf, stageOf, stagesOf } from "./stages.ts"

/**
 * What the plugin keeps of GitHub in the store, and how a read becomes a batch. Pure.
 *
 * A row holds the fields the store declares (`store.ts`), then what the page shows of it: the
 * model, its description. A pull request's threads and checks are rows it owns. `me` is who read it
 * (its role is mine); `glimpse` what the searches said of it then (`freshness.ts`); `asksMe` that a
 * search found it as one a review is asked of me on, which its own read does not say of a team.
 */
export const PullRequestRow = Schema.Struct({
  repository: Schema.String,
  number: Schema.Number,
  reference: Schema.String,
  author: Schema.String,
  state: Schema.String,
  draft: Schema.Boolean,
  labels: Schema.Array(Schema.String),
  updatedAt: Schema.String,
  me: Schema.String,
  glimpse: Schema.String,
  asksMe: Schema.Boolean,
  pullRequest: PullRequest,
  description: Schema.String,
  descriptionCut: Schema.Boolean,
  facts: PullRequestFacts,
  discussionsCut: Schema.Boolean,
})
export type PullRequestRow = typeof PullRequestRow.Type

/** An issue's row; its comments are read when its page asks for them (the value `comments`). */
export const IssueRow = Schema.Struct({
  repository: Schema.String,
  number: Schema.Number,
  reference: Schema.String,
  author: Schema.String,
  state: Schema.String,
  assignees: Schema.Array(Schema.String),
  labels: Schema.Array(Schema.String),
  updatedAt: Schema.String,
  me: Schema.String,
  issue: Issue,
  description: Schema.String,
  descriptionCut: Schema.Boolean,
})
export type IssueRow = typeof IssueRow.Type

const decodedWith = <A, I>(schema: Schema.Codec<A, I>) => {
  const decode = Schema.decodeUnknownOption(schema)
  return (row: Row): A | null => Option.getOrNull(decode(row.data))
}

/** The rows as the plugin wrote them; `null` when one no longer decodes. */
export const pullRequestRowOf = decodedWith(PullRequestRow)
export const issueRowOf = decodedWith(IssueRow)
export const discussionOf = decodedWith(Discussion)
export const checksRowOf = decodedWith(PullRequestChecks)

/** A pull request or an issue, by its row: what a function or a write is about. */
export type ItemRow = PullRequestRow | IssueRow

export interface Subject {
  readonly kind: "pull_request" | "issue"
  readonly id: string
  readonly repository: string
  readonly number: number
  readonly url: string
  readonly labels: ReadonlyArray<string>
  readonly assignees: ReadonlyArray<string>
}

export const subjectOfRow = (row: ItemRow): Subject => {
  const kind = "pullRequest" in row ? "pull_request" : "issue"
  const item = "pullRequest" in row ? row.pullRequest : row.issue
  const assignees = "pullRequest" in row ? row.pullRequest.extras.assignees : row.issue.assignees
  const { id, repository, number, url } = item
  return {
    kind,
    id,
    repository,
    number,
    url,
    labels: row.labels,
    assignees: assignees.map((one) => one.username),
  }
}

/** What a pull request's row holds of a whole read. */
export const pullRequestRowOfRead = (
  read: PullRequestRead,
  kept: { readonly me: string; readonly glimpse: string; readonly asksMe: boolean },
): PullRequestRow => {
  const pr = read.pullRequest
  return {
    repository: pr.repositoryId,
    number: pr.number,
    reference: referenceOf(pr),
    author: pr.author,
    state: pr.state,
    draft: pr.draft,
    labels: pr.labels,
    updatedAt: pr.updatedAt,
    ...kept,
    pullRequest: pr,
    description: read.description,
    descriptionCut: read.descriptionCut,
    facts: read.facts,
    discussionsCut: read.discussionsCut,
  }
}

/** What an issue's row holds of a read. */
export const issueRowOfRead = (read: IssueRead, me: string): IssueRow => {
  const issue = read.issue
  return {
    repository: issue.repositoryId,
    number: issue.number,
    reference: referenceOf(issue),
    author: issue.author.username,
    state: issue.state,
    assignees: issue.assignees.map((one) => one.username),
    labels: issue.labels.map((one) => one.name),
    updatedAt: issue.updatedAt,
    me,
    issue,
    description: read.description,
    descriptionCut: read.descriptionCut,
  }
}

/** A pull request to write: its row, and what it owns. */
export interface PullRequestEntry {
  readonly row: PullRequestRow
  readonly discussions: ReadonlyArray<Discussion>
  readonly checks: PullRequestChecks
}

/** The row of a pull request, its threads and its checks under it. */
const batchRowOf = ({ row, discussions, checks }: PullRequestEntry): BatchRow => ({
  id: row.pullRequest.id,
  data: row,
  children: {
    thread: discussions.map((discussion) => ({ id: discussion.id, data: discussion })),
    checks: [{ id: row.pullRequest.id, data: checks }],
  },
})

/**
 * A full batch of a read: the pull requests and issues read, those kept (by id, their rows known),
 * and the repositories and authors of all. Every row the instance still has is listed, so what is
 * not here leaves it.
 */
export const batchOf = (input: {
  readonly pullRequests?: ReadonlyArray<PullRequestEntry>
  readonly keptPullRequests?: ReadonlyArray<PullRequestRow>
  readonly issues?: ReadonlyArray<IssueRow>
  readonly keptIssues?: ReadonlyArray<IssueRow>
}): Batch => {
  const { pullRequests = [], keptPullRequests = [], issues = [], keptIssues = [] } = input
  const repositories = new Map<string, { path: string }>()
  const users = new Map<string, { name: string; avatarUrl: string | null }>()
  for (const { pullRequest } of [...pullRequests.map(({ row }) => row), ...keptPullRequests]) {
    const { author } = pullRequest.extras
    repositories.set(pullRequest.repositoryId, { path: pullRequest.repository })
    users.set(author.username, { name: author.name, avatarUrl: author.avatarUrl })
  }
  for (const { issue } of [...issues, ...keptIssues]) {
    repositories.set(issue.repositoryId, { path: issue.repository })
    users.set(issue.author.username, { name: issue.author.name, avatarUrl: issue.author.avatarUrl })
  }
  const kept = (id: string) => ({ id, kept: true as const })
  const pulls = [
    ...pullRequests.map(batchRowOf),
    ...keptPullRequests.map(({ pullRequest }) => kept(pullRequest.id)),
  ]
  const others = [
    ...issues.map((row) => ({ id: row.issue.id, data: row })),
    ...keptIssues.map(({ issue }) => kept(issue.id)),
  ]
  // A kind with no row is left out: a source may not have it (`synced` gives no issue).
  return {
    full: true,
    rows: {
      ...(pulls.length === 0 ? {} : { pull_request: pulls }),
      ...(others.length === 0 ? {} : { issue: others }),
      repository: [...repositories].map(([id, data]) => ({ id, data })),
      user: [...users].map(([id, data]) => ({ id, data })),
    },
  }
}

/** A pull request as a list shows it. */
export const itemOf = (
  row: PullRequestRow,
  fetchedAt: number,
  filters: (pr: PullRequest, stages: ReadonlyArray<string>) => ReadonlyArray<string>,
): PullRequestItem => {
  const pr = row.pullRequest
  return {
    pullRequest: pr,
    stage: stageOf(pr),
    blocks: blocksOf(pr),
    filters: filters(pr, stagesOf(pr)),
    fetchedAt,
  }
}

/** An issue as the list shows it. */
export const issueItemOf = (row: IssueRow, fetchedAt: number): IssueItem => ({
  issue: row.issue,
  stage: issueStageOf(row.issue),
  fetchedAt,
})

/** The latest activity first. */
export const byActivity = (a: PullRequestItem, b: PullRequestItem): number =>
  b.pullRequest.updatedAt.localeCompare(a.pullRequest.updatedAt)
export const byIssueActivity = (a: IssueItem, b: IssueItem): number =>
  b.issue.updatedAt.localeCompare(a.issue.updatedAt)
