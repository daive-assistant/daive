import { RemoteError } from "@daive/sdk/server"
import { Effect, type Schema } from "effect"
import type { PullRequest, PullRequestCommits, SyncCut } from "../../shared/model.ts"
import { originOf, type Reference } from "../../shared/reference.ts"
import type { Connection, GitHubClient } from "../adapters/github.ts"
import {
  type AnsweredIssue,
  type AnsweredItem,
  type AnsweredPullRequest,
  type Glimpse,
  IssuesFound,
  ItemAnswer,
  ItemByReferenceAnswer,
  PullRequestsFound,
  RestCommits,
  RestFiles,
  RestJobs,
  RestLabel,
  RestRuns,
  RestStatus,
  ViewerAnswer,
} from "../domain/answers.ts"
import { checksByRest } from "../domain/checks.ts"
import type { FilesRead } from "../domain/diff.ts"
import { isRefusedNode, refusalOf, refusesChecks, UNKNOWN_FIELD } from "../domain/errors.ts"
import type { Asker } from "../domain/limits.ts"
import { linkOfServer, repositoryPath } from "../domain/links.ts"
import {
  asksMyReview,
  issueSearchOf,
  itemByReferenceQuery,
  itemQuery,
  pullRequestSearchOf,
  SEARCH_PAGES,
  searchIssuesQuery,
  searchPullRequestsQuery,
  viewerQuery,
} from "../domain/queries.ts"
import {
  type IssueRead,
  issueRead,
  type PullRequestRead,
  pullRequestRead,
  type ReadAs,
} from "../domain/read.ts"
import { type GitHubWrite, requestOf } from "../domain/writes.ts"
import type { Pace } from "./pace.ts"

/** The pages of 100 files read of a pull request: GitHub gives 3,000 at most, Daive the first 1,000. */
const FILES_PAGES = 10

/** Runs of GitHub Actions read for a token that reads no check. */
const RUNS_READ = 20

/** What the searches of pull requests found. */
export interface FoundPullRequests {
  readonly glimpses: ReadonlyMap<string, Glimpse>
  /** Those a search found as awaiting a review of mine or of a team of mine. */
  readonly asksMe: ReadonlySet<string>
  readonly cut: ReadonlyArray<SyncCut>
  /** How many results GitHub refused to the token: an organization's rules. */
  readonly refused: number
}

export interface FoundIssues {
  readonly issues: ReadonlyArray<IssueRead>
  readonly cut: ReadonlyArray<SyncCut>
  readonly refused: number
}

/** What the copy knows of a pull request that its own read does not say. */
export interface Known {
  readonly teamAsksMe: boolean
  readonly before: Pick<PullRequest, "hasConflicts" | "mergeState"> | null
}

type AnsweredWhole = AnsweredPullRequest | (AnsweredIssue & { readonly __typename: "Issue" })

/** Whether an answer reads whole: a node of another type, or one that does not read, has no id. */
const isWhole = (item: AnsweredItem): item is AnsweredWhole => "id" in item

/** The reads of GitHub the plugin makes, on a connection, and its one door to write. */
export const makeReader = ({ rest, graphql }: GitHubClient, pace: Pace) => {
  /** The servers that do not know the newer fields of an issue. */
  const older = new Set<string>()

  /** A read whose text may ask for fields an older server does not know: asked again without. */
  const withFields = <A>(
    { url }: Connection,
    run: (bare: boolean) => Effect.Effect<A, RemoteError>,
  ): Effect.Effect<A, RemoteError> =>
    Effect.suspend(() =>
      older.has(url)
        ? run(true)
        : run(false).pipe(
            Effect.catchIf(
              (error) => error.code === UNKNOWN_FIELD,
              () => {
                older.add(url)
                return run(true)
              },
            ),
          ),
    )

  const user = (connection: Connection, asker: Asker = "me") =>
    pace
      .read(asker, graphql.query(connection, viewerQuery, ViewerAnswer))
      .pipe(Effect.map(({ viewer }) => viewer))

  /** The pages of one search, one after the other, and how many of its results were refused. */
  const search = <A>(
    query: string,
    page: (after: string | null) => Effect.Effect<Page<A>, RemoteError>,
  ) =>
    Effect.gen(function* () {
      const items: Array<A> = []
      let refused = 0
      let after: string | null = null
      let total = 0
      for (let at = 0; at < SEARCH_PAGES; at++) {
        const answered: Page<A> = yield* page(after)
        const { data, errors } = answered
        const { issueCount, pageInfo, nodes } = data.search
        items.push(...(nodes ?? []).filter((node) => node !== null))
        refused += errors.filter(isRefusedNode).length
        total = issueCount
        if (!pageInfo.hasNextPage || pageInfo.endCursor === null) {
          return { items, refused, cut: [] }
        }
        after = pageInfo.endCursor
      }
      const cut: ReadonlyArray<SyncCut> = [{ query, read: items.length, total }]
      return { items, refused, cut }
    })

  /** What the searches `queries` find of the open pull requests, one search after the other. */
  const searchPullRequests = (
    connection: Connection,
    asker: Asker,
    queries: ReadonlyArray<string>,
  ): Effect.Effect<FoundPullRequests, RemoteError> =>
    Effect.gen(function* () {
      const glimpses = new Map<string, Glimpse>()
      const asksMe = new Set<string>()
      const cut: Array<SyncCut> = []
      let refused = 0
      for (const query of queries) {
        const found = yield* search(query, (after) =>
          pace.read(
            asker,
            graphql.partial(
              connection,
              searchPullRequestsQuery(pullRequestSearchOf(query), after),
              PullRequestsFound,
            ),
          ),
        )
        for (const item of found.items) {
          glimpses.set(item.id, item)
          if (asksMyReview(query)) asksMe.add(item.id)
        }
        cut.push(...found.cut)
        refused += found.refused
      }
      return { glimpses, asksMe, cut, refused }
    })

  /** The open issues the searches `queries` find, each whole but for its comments. */
  const searchIssues = (
    connection: Connection,
    asker: Asker,
    queries: ReadonlyArray<string>,
    me: string,
  ): Effect.Effect<FoundIssues, RemoteError> =>
    Effect.gen(function* () {
      const issues = new Map<string, IssueRead>()
      const cut: Array<SyncCut> = []
      let refused = 0
      const origin = originOf(connection.url)
      for (const query of queries) {
        const found = yield* search(query, (after) =>
          withFields(connection, (bare) =>
            pace.read(
              asker,
              graphql.partial(
                connection,
                searchIssuesQuery(issueSearchOf(query), after, bare),
                IssuesFound,
              ),
            ),
          ),
        )
        for (const item of found.items) issues.set(item.id, issueRead(item, { me, origin }))
        cut.push(...found.cut)
        refused += found.refused
      }
      return { issues: [...issues.values()], cut, refused }
    })

  /** The checks of a commit by REST: the jobs of GitHub Actions, and the commit's statuses. */
  const restChecks = (connection: Connection, repository: string, sha: string) =>
    Effect.gen(function* () {
      const base = repositoryPath(repository)
      const orNothing = <A>(read: Effect.Effect<A, RemoteError>, nothing: A) =>
        Effect.catchIf(
          read,
          (error) => error.reason === "forbidden" || error.reason === "missing",
          () => Effect.succeed(nothing),
        )
      const { workflow_runs: runs, total_count } = yield* orNothing(
        rest.get(connection, `${base}/actions/runs`, RestRuns, {
          head_sha: sha,
          per_page: RUNS_READ,
        }),
        { total_count: 0, workflow_runs: [] },
      )
      const withJobs = yield* Effect.forEach(
        runs,
        (run) =>
          Effect.map(
            orNothing(
              rest.get(connection, `${base}/actions/runs/${run.id}/jobs`, RestJobs, {
                per_page: 100,
              }),
              { total_count: 0, jobs: [] },
            ),
            (found) => ({ ...run, jobs: found.jobs, total: found.total_count }),
          ),
        { concurrency: 3 },
      )
      const status = yield* orNothing(
        rest.get(connection, `${base}/commits/${sha}/status`, RestStatus, { per_page: 100 }),
        { total_count: 0, statuses: [] },
      )
      return {
        checks: checksByRest(withJobs, status.statuses),
        total:
          withJobs.reduce((sum, run) => sum + run.total, 0) +
          status.total_count +
          Math.max(0, total_count - runs.length),
      }
    })

  /** A pull request or an issue as it was answered, its checks read apart when they were refused. */
  const wholeOf = (
    connection: Connection,
    as: ReadAs,
    item: AnsweredItem | null,
    errors: Parameters<typeof refusalOf>[0],
    known: (id: string) => Known | null,
  ): Effect.Effect<PullRequestRead | IssueRead | null, RemoteError> =>
    Effect.gen(function* () {
      if (item === null) {
        // Hidden by an organization's rules is not gone.
        return errors.length > 0 && refusalOf(errors).reason === "forbidden"
          ? yield* new RemoteError({ ...refusalOf(errors), status: 200 })
          : null
      }
      if (!isWhole(item)) {
        return item.__typename === "PullRequest" || item.__typename === "Issue"
          ? yield* new RemoteError({ reason: "unexpected", status: 200, code: null })
          : null
      }
      if (item.__typename === "Issue") return issueRead(item, as)
      const partial = refusesChecks(errors)
        ? yield* restChecks(connection, item.repository.nameWithOwner, item.headRefOid)
        : null
      return pullRequestRead(item, as, { partial, ...known(item.id) })
    })

  const missingAsNull = <A>(
    read: Effect.Effect<A, RemoteError>,
  ): Effect.Effect<A | null, RemoteError> =>
    Effect.catchIf(
      read,
      (error) => error.reason === "missing",
      () => Effect.succeed(null),
    )

  /** The pull request or the issue of the global id `id`, whole; `null` when GitHub knows none. */
  const byId = (
    connection: Connection,
    asker: Asker,
    id: string,
    as: ReadAs,
    known: (id: string) => Known | null,
  ) =>
    withFields(connection, (bare) =>
      pace.read(asker, graphql.partial(connection, itemQuery(id, bare), ItemAnswer)),
    ).pipe(
      Effect.flatMap(({ data, errors }) => wholeOf(connection, as, data.node, errors, known)),
      missingAsNull,
    )

  /** The pull request or the issue `ref` names, whole; `null` when GitHub knows none. */
  const byReference = (
    connection: Connection,
    asker: Asker,
    ref: Reference,
    as: ReadAs,
    known: (id: string) => Known | null,
  ) =>
    withFields(connection, (bare) =>
      pace.read(
        asker,
        graphql.partial(connection, itemByReferenceQuery(ref, bare), ItemByReferenceAnswer),
      ),
    ).pipe(
      Effect.flatMap(({ data, errors }) =>
        wholeOf(connection, as, data.repository?.issueOrPullRequest ?? null, errors, known),
      ),
      missingAsNull,
    )

  const pullPath = (ref: Reference) => `${repositoryPath(ref.repository)}/pulls/${ref.number}`

  /** The commits of a pull request, newest first: GitHub gives the first 250. */
  const commits = (
    connection: Connection,
    ref: Reference,
    count: number,
  ): Effect.Effect<PullRequestCommits, RemoteError> =>
    rest.pages(connection, `${pullPath(ref)}/commits`, RestCommits).pipe(
      Effect.map(({ items }) => ({
        commits: items
          .map((one) => ({
            sha: one.sha,
            shortId: one.sha.slice(0, 7),
            title: one.commit.message.split("\n")[0] ?? "",
            authorName: one.commit.author?.name ?? "",
            authoredAt: one.commit.author?.date ?? "",
            url: linkOfServer(one.html_url, originOf(connection.url)),
          }))
          .toReversed(),
        more: Math.max(0, count - items.length),
      })),
    )

  /** The files a pull request changes, with their hunks: where a comment of a review may go. */
  const files = (connection: Connection, ref: Reference): Effect.Effect<FilesRead, RemoteError> =>
    rest.pages(connection, `${pullPath(ref)}/files`, RestFiles, {}, { maxPages: FILES_PAGES })

  /** Whether a repository has the label `name`: GitHub would create one it lacks. */
  const hasLabel = (connection: Connection, repository: string, name: string) =>
    rest
      .get(
        connection,
        `${repositoryPath(repository)}/labels/${encodeURIComponent(name)}`,
        RestLabel,
      )
      .pipe(
        Effect.as(true),
        Effect.catchIf(
          (error) => error.reason === "missing",
          () => Effect.succeed(false),
        ),
      )

  /**
   * Sends `what` on the pull request or the issue `ref`, its answer decoded with `answer`: the
   * plugin's one door to write on GitHub, for the closed list of `domain/writes.ts`. Sent once and
   * never tried again: an unanswered write may have been taken.
   */
  const write = <A, I>(
    connection: Connection,
    ref: Reference,
    what: GitHubWrite,
    answer: Schema.Codec<A, I>,
  ): Effect.Effect<A, RemoteError> => {
    const sent = requestOf(ref, what)
    return sent._tag === "Rest"
      ? rest.write(connection, sent.method, sent.path, sent.body, answer)
      : graphql.mutate(connection, sent.request, answer)
  }

  return {
    user,
    searchPullRequests,
    searchIssues,
    byId,
    byReference,
    commits,
    files,
    hasLabel,
    write,
  }
}

/** One page of a search, with what GitHub refused of it. */
interface Page<A> {
  readonly data: {
    readonly search: {
      readonly issueCount: number
      readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null }
      readonly nodes: ReadonlyArray<A | null> | null
    }
  }
  readonly errors: Parameters<typeof refusalOf>[0]
}

export type Reader = ReturnType<typeof makeReader>
