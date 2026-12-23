import { VALUE_LIMITS } from "@daive/sdk/contracts"
import type { RemoteError, RemoteParams } from "@daive/sdk/server"
import { Clock, Effect, type Schema } from "effect"
import type { ListScope } from "../../shared/filter.ts"
import type {
  Discussion,
  MergeRequest,
  MergeRequestCommits,
  MergeRequestFacts,
  MergeRequestPipeline,
  SyncCut,
} from "../../shared/model.ts"
import { type MergeRequestReference, originOf } from "../../shared/reference.ts"
import type { Connection, GitLabRest } from "../adapters/rest.ts"
import { linkOfInstance, mergeRequestUrlOf, projectSegment } from "../domain/links.ts"
import {
  commitsOf,
  diffRefsOf,
  diffStatsOf,
  discussionsOf,
  factsOf,
  headPipelineIdOf,
  mergeRequestOf,
  pipelineOf,
  RestApprovalState,
  RestApprovals,
  RestCommits,
  RestDiffs,
  RestDiscussion,
  RestDiscussions,
  RestJobs,
  RestLabels,
  type RestMergeRequest,
  RestMergeRequest as RestMergeRequestSchema,
  RestMergeRequests,
  RestPipeline,
  RestProject,
  RestReviewers,
  RestToken,
  RestUser,
  RestUsers,
  RestVersion,
  threadFactsOf,
} from "../domain/rest.ts"
import type { DiffRefs } from "../domain/review.ts"
import { type GitLabWrite, requestOf } from "../domain/writes.ts"

/** How many merge requests are read at once. */
const CONCURRENCY = 4

/** How long a project's default branch is kept before it is read again: it seldom changes. */
const DEFAULT_BRANCH_TTL = 60 * 60 * 1000

/** The pages of 100 files read of a diff: the 1,000 files GitLab compares by default. */
const DIFF_PAGES = 10

/** A listed merge request that keeps its last full read: only its id. */
export interface Kept {
  readonly kept: string
}

/** A merge request read in full: what the page needs beside the list's row. */
export interface FullRead {
  readonly mergeRequest: MergeRequest
  readonly description: string
  /** The description was longer than a value may be: what is here is its start. */
  readonly descriptionCut: boolean
  readonly discussions: ReadonlyArray<Discussion>
  readonly discussionsCut: boolean
  readonly facts: MergeRequestFacts
  readonly pipelineId: number | null
}

/** A description, cut when it is longer than a value may be: the page says so, in its words. */
export const descriptionOf = (text: string): { readonly text: string; readonly cut: boolean } =>
  text.length <= VALUE_LIMITS.text - 100
    ? { text, cut: false }
    : { text: text.slice(0, VALUE_LIMITS.text - 100), cut: true }

/** The links of a merge request kept only when they are the instance's own. */
const hardened = (mr: MergeRequest, connection: Connection): MergeRequest => {
  const origin = originOf(connection.url)
  return {
    ...mr,
    url: linkOfInstance(mr.url, origin) ?? mergeRequestUrlOf(connection.url, mr),
    pipelineUrl: linkOfInstance(mr.pipelineUrl, origin),
  }
}

/** The links of the facts kept only when they are the instance's own. */
const hardenedFacts = (facts: MergeRequestFacts, connection: Connection): MergeRequestFacts =>
  facts.milestone === null
    ? facts
    : {
        ...facts,
        milestone: {
          ...facts.milestone,
          url: linkOfInstance(facts.milestone.url, originOf(connection.url)),
        },
      }

/** The reads of GitLab the plugin makes, on a connection. */
export const makeReader = (rest: GitLabRest) => {
  const user = (connection: Connection) => rest.get(connection, "/user", RestUser)

  const version = (connection: Connection) =>
    rest.get(connection, "/version", RestVersion).pipe(
      Effect.map((found) => found.version),
      Effect.catchIf(
        (error) => error.reason !== "unreachable",
        () => Effect.succeed(null),
      ),
    )

  const token = (connection: Connection) =>
    rest.get(connection, "/personal_access_tokens/self", RestToken).pipe(
      Effect.map((found): RestToken | null => found),
      Effect.catchIf(
        (error) => error.reason !== "unreachable",
        () => Effect.succeed(null),
      ),
    )

  /**
   * The open merge requests GitLab gives for one sync query, as it narrows them (`listScopeOf`):
   * from a project, else a group of that path, else every one I can see; the most recently updated
   * first, five pages of 100 at most, with what GitLab says they total.
   */
  const listOf = (
    connection: Connection,
    scope: { readonly path: string | null; readonly params: RemoteParams },
  ) => {
    const params = {
      state: "opened",
      scope: "all",
      with_labels_details: "true",
      order_by: "updated_at",
      ...scope.params,
    }
    const listFrom = (path: string) => rest.pages(connection, path, RestMergeRequests, params)
    if (scope.path === null) return listFrom("/merge_requests")
    const segment = projectSegment(scope.path)
    return listFrom(`/projects/${segment}/merge_requests`).pipe(
      Effect.catchIf(
        (error) => error.reason === "missing",
        () => listFrom(`/groups/${segment}/merge_requests`),
      ),
      // Neither a project nor a group of that path: the query brings none.
      Effect.catchIf(
        (error) => error.reason === "missing",
        () => Effect.succeed({ items: [], total: 0, truncated: false }),
      ),
    )
  }

  /**
   * What the sync queries bring: one GitLab list per query, and one per project of the merge
   * requests `named` (those still open), each merge request once; and the queries GitLab gave fewer of than it holds (`total` `null` when it does not say how many).
   */
  const synced = (
    connection: Connection,
    queries: ReadonlyArray<{ readonly query: string; readonly scope: ListScope }>,
    named: ReadonlyArray<MergeRequestReference> = [],
  ): Effect.Effect<
    { readonly items: ReadonlyArray<RestMergeRequest>; readonly cut: ReadonlyArray<SyncCut> },
    RemoteError
  > =>
    Effect.all(
      {
        lists: Effect.forEach(
          queries,
          ({ query, scope }) =>
            listOf(connection, scope).pipe(Effect.map((page) => ({ query, page }))),
          { concurrency: 3 },
        ),
        named: Effect.forEach(
          [...new Set(named.map(({ project }) => project))],
          (path) =>
            Effect.map(
              listOf(connection, {
                path,
                params: {
                  "iids[]": named
                    .filter(({ project }) => project === path)
                    .map(({ iid }) => String(iid)),
                },
              }),
              ({ items }) => items,
            ),
          { concurrency: 3 },
        ),
      },
      { concurrency: "unbounded" },
    ).pipe(
      Effect.map(({ lists, named }) => {
        const byId = new Map<number, RestMergeRequest>()
        for (const item of [...lists.flatMap(({ page }) => page.items), ...named.flat()]) {
          if (!byId.has(item.id)) byId.set(item.id, item)
        }
        return {
          items: [...byId.values()],
          cut: lists.flatMap(({ query, page }) =>
            page.truncated ? [{ query, read: page.items.length, total: page.total }] : [],
          ),
        }
      }),
    )

  /** The default branches read, by instance and project, with when they were read. */
  const branches = new Map<string, { readonly branch: string | null; readonly at: number }>()

  /**
   * The default branch of a project, read once an hour; `null` when GitLab does not say (a
   * project without a commit). A failed read keeps what was read before and is tried again.
   */
  const defaultBranch = (
    connection: Connection,
    projectId: number,
  ): Effect.Effect<string | null, RemoteError> =>
    Effect.gen(function* () {
      const key = `${connection.url}#${projectId}`
      const now = yield* Clock.currentTimeMillis
      const held = branches.get(key)
      if (held !== undefined && now - held.at < DEFAULT_BRANCH_TTL) return held.branch
      return yield* rest.get(connection, `/projects/${projectId}`, RestProject).pipe(
        Effect.map((project) => project.default_branch ?? null),
        Effect.tap((branch) => Effect.sync(() => branches.set(key, { branch, at: now }))),
        Effect.catchIf(
          (error) => error.reason !== "unreachable",
          () => Effect.succeed(held?.branch ?? null),
        ),
      )
    })

  const mergeRequestPath = (project: string | number, iid: number) =>
    `/projects/${typeof project === "number" ? project : projectSegment(project)}/merge_requests/${iid}`

  /** One merge request in full: itself, its approvals, threads, diff and reviewers. */
  const readFull = (input: {
    readonly connection: Connection
    readonly project: string | number
    readonly iid: number
    readonly me: string
    readonly serviceAccounts: ReadonlyArray<string>
  }): Effect.Effect<FullRead | null, RemoteError> =>
    Effect.gen(function* () {
      const { connection, me } = input
      const path = mergeRequestPath(input.project, input.iid)
      const raw = yield* rest.get(connection, path, RestMergeRequestSchema, {
        with_labels_details: "true",
        include_diverged_commits_count: "true",
      })
      const branch = yield* defaultBranch(connection, raw.project_id)
      const side = yield* Effect.all(
        {
          approvals: rest.get(connection, `${path}/approvals`, RestApprovals).pipe(
            Effect.map((found): RestApprovals | null => found),
            Effect.catchIf(
              (error) => error.reason === "missing" || error.reason === "forbidden",
              () => Effect.succeed(null),
            ),
          ),
          approvalState: rest.get(connection, `${path}/approval_state`, RestApprovalState).pipe(
            Effect.map((found): RestApprovalState | null => found),
            Effect.catchIf(
              (error) =>
                error.reason === "missing" ||
                error.reason === "forbidden" ||
                error.reason === "unexpected",
              () => Effect.succeed(null),
            ),
          ),
          diffStats: rest.pages(connection, `${path}/diffs`, RestDiffs).pipe(
            Effect.map((page) => (page.truncated ? null : diffStatsOf(page.items))),
            Effect.catchIf(
              (error) =>
                error.reason === "missing" ||
                error.reason === "forbidden" ||
                error.reason === "unexpected",
              () => Effect.succeed(null),
            ),
          ),
          discussions: rest.pages(connection, `${path}/discussions`, RestDiscussions),
          reviewers: rest.get(connection, `${path}/reviewers`, RestReviewers).pipe(
            Effect.map((found): RestReviewers | null => found),
            Effect.catchIf(
              (error) =>
                error.reason === "missing" ||
                error.reason === "forbidden" ||
                error.reason === "unexpected",
              () => Effect.succeed(null),
            ),
          ),
        },
        { concurrency: 5 },
      ).pipe(
        Effect.map(({ approvals, approvalState, diffStats, discussions, reviewers }) => ({
          approvals,
          approvalState,
          diffStats,
          discussions: discussions.items,
          discussionsCut: discussions.truncated,
          reviewers,
        })),
      )
      const mergeRequest = mergeRequestOf({
        raw,
        approvals: side.approvals,
        threads: threadFactsOf(side.discussions, me, input.serviceAccounts),
        me,
        reviewers: side.reviewers,
        diffStats: side.diffStats,
        defaultBranch: branch,
      })
      if (mergeRequest === null) return null
      const safe = hardened(mergeRequest, connection)
      const description = descriptionOf(raw.description ?? "")
      return {
        mergeRequest: safe,
        description: description.text,
        descriptionCut: description.cut,
        discussions: discussionsOf(side.discussions, safe.url),
        discussionsCut: side.discussionsCut,
        facts: hardenedFacts(factsOf(raw, side.approvals, side.approvalState), connection),
        pipelineId: headPipelineIdOf(raw),
      }
    })

  /**
   * Every listed merge request in full, but those `kept` says can keep their last full read
   * (`canKeep`): those come back as `kept`. One that went missing meanwhile is left out.
   */
  const readAll = (input: {
    readonly connection: Connection
    readonly items: ReadonlyArray<RestMergeRequest>
    readonly me: string
    readonly serviceAccounts: ReadonlyArray<string>
    readonly kept: (item: RestMergeRequest) => boolean
  }): Effect.Effect<ReadonlyArray<FullRead | Kept>, RemoteError> => {
    const toRead = input.items.filter((item) => !input.kept(item))
    // Each project's default branch once, before its merge requests ask for it at once.
    return Effect.forEach(
      [...new Set(toRead.map((item) => item.project_id))],
      (projectId) => defaultBranch(input.connection, projectId),
      { concurrency: CONCURRENCY, discard: true },
    ).pipe(
      Effect.andThen(
        Effect.forEach(
          input.items,
          (item): Effect.Effect<FullRead | Kept | null, RemoteError> =>
            input.kept(item)
              ? Effect.succeed({ kept: String(item.id) })
              : readFull({ ...input, project: item.project_id, iid: item.iid }).pipe(
                  Effect.catchIf(
                    (error) => error.reason === "missing",
                    () => Effect.succeed(null),
                  ),
                ),
          { concurrency: CONCURRENCY },
        ),
      ),
      Effect.map((reads) => reads.filter((read) => read !== null)),
    )
  }

  /** The iids of the open merge requests of a project from a branch (`into` one, if given), the most recently updated first. */
  const fromBranch = (
    connection: Connection,
    project: string,
    branch: string,
    into: string | null,
  ) =>
    rest
      .get(connection, `/projects/${projectSegment(project)}/merge_requests`, RestMergeRequests, {
        state: "opened",
        scope: "all",
        order_by: "updated_at",
        source_branch: branch,
        ...(into === null ? {} : { target_branch: into }),
      })
      .pipe(Effect.map((found) => found.map((one) => one.iid)))

  /** What became of a merge request that left the lists. */
  const stateOf = (connection: Connection, project: string, iid: number) =>
    rest.get(connection, mergeRequestPath(project, iid), RestMergeRequestSchema).pipe(
      Effect.map((raw) =>
        raw.state === "merged" ? "merged" : raw.state === "closed" ? "closed" : "opened",
      ),
      Effect.catchIf(
        (error) => error.reason === "missing" || error.reason === "forbidden",
        () => Effect.succeed("unknown" as const),
      ),
    )

  /**
   * The head pipeline of a merge request and its jobs; jobs `null` when the token may not read
   * them (`read_build`). Links kept only on the instance.
   */
  const pipeline = (
    connection: Connection,
    projectId: number,
    pipelineId: number | null,
  ): Effect.Effect<MergeRequestPipeline, RemoteError> =>
    pipelineId === null
      ? Effect.succeed(pipelineOf(null, null))
      : Effect.gen(function* () {
          const base = `/projects/${projectId}/pipelines/${pipelineId}`
          const [head, own, triggers] = yield* Effect.all(
            [
              rest.get(connection, base, RestPipeline),
              rest.pages(connection, `${base}/jobs`, RestJobs, { include_retried: "false" }).pipe(
                Effect.map((page) => ({ items: page.items, truncated: page.truncated })),
                Effect.catchIf(
                  (error) => error.reason === "forbidden",
                  () => Effect.succeed(null),
                ),
              ),
              // Its trigger jobs, which `/jobs` leaves out (`/trigger_jobs` since GitLab 19.2, which
              // still answers this one).
              rest.pages(connection, `${base}/bridges`, RestJobs).pipe(
                Effect.catchIf(
                  (error) => error.reason === "forbidden" || error.reason === "missing",
                  () => Effect.succeed({ items: [], truncated: false }),
                ),
              ),
            ],
            { concurrency: 3 },
          )
          const jobs =
            own === null
              ? null
              : {
                  items: [...own.items, ...triggers.items],
                  truncated: own.truncated || triggers.truncated,
                }
          const origin = originOf(connection.url)
          const read = pipelineOf(head, jobs)
          return {
            ...read,
            pipeline:
              read.pipeline === null
                ? null
                : { ...read.pipeline, url: linkOfInstance(read.pipeline.url, origin) },
            jobs: read.jobs.map((job) => ({ ...job, url: linkOfInstance(job.url, origin) })),
          }
        })

  /** The commits of a merge request, newest first. */
  const commits = (
    connection: Connection,
    projectId: number,
    iid: number,
  ): Effect.Effect<MergeRequestCommits, RemoteError> =>
    rest.pages(connection, `${mergeRequestPath(projectId, iid)}/commits`, RestCommits).pipe(
      Effect.map((page) => {
        const read = commitsOf(page)
        const origin = originOf(connection.url)
        return {
          ...read,
          commits: read.commits.map((commit) => ({
            ...commit,
            url: linkOfInstance(commit.url, origin),
          })),
        }
      }),
    )

  /** A merge request as GitLab says it now: what a write checks just before it leaves. */
  const current = (
    connection: Connection,
    projectId: number,
    iid: number,
  ): Effect.Effect<RestMergeRequest, RemoteError> =>
    rest.get(connection, mergeRequestPath(projectId, iid), RestMergeRequestSchema)

  /** The SHAs of the diff of a merge request, read now; `null` while GitLab computes it. */
  const diffRefs = (
    connection: Connection,
    projectId: number,
    iid: number,
  ): Effect.Effect<DiffRefs | null, RemoteError> =>
    current(connection, projectId, iid).pipe(Effect.map(diffRefsOf))

  /** The files a merge request changes, read now: as many as GitLab compares by default. */
  const diffs = (
    connection: Connection,
    projectId: number,
    iid: number,
  ): Effect.Effect<{ readonly items: RestDiffs; readonly truncated: boolean }, RemoteError> =>
    rest.pages(
      connection,
      `${mergeRequestPath(projectId, iid)}/diffs`,
      RestDiffs,
      {},
      { maxPages: DIFF_PAGES },
    )

  /** The discussion `id` of a merge request; `missing` when it is not one of its own. */
  const discussion = (
    connection: Connection,
    projectId: number,
    iid: number,
    id: string,
  ): Effect.Effect<RestDiscussion, RemoteError> =>
    rest.get(
      connection,
      `${mergeRequestPath(projectId, iid)}/discussions/${encodeURIComponent(id)}`,
      RestDiscussion,
    )

  /**
   * Whether the project `projectId` (or one of its groups) has the label `name`, as it is written:
   * GitLab searches by a part of the name, the label is the one named exactly.
   */
  const hasLabel = (
    connection: Connection,
    projectId: number,
    name: string,
  ): Effect.Effect<boolean, RemoteError> =>
    rest
      .pages(connection, `/projects/${projectId}/labels`, RestLabels, {
        search: name,
        include_ancestor_groups: "true",
      })
      .pipe(Effect.map((page) => page.items.some((label) => label.name === name)))

  /** The id of the user `username`, `null` when GitLab knows none of that name. */
  const userId = (
    connection: Connection,
    username: string,
  ): Effect.Effect<number | null, RemoteError> =>
    rest
      .get(connection, "/users", RestUsers, { username })
      .pipe(
        Effect.map(
          (found) =>
            found.find((one) => one.username.toLowerCase() === username.toLowerCase())?.id ?? null,
        ),
      )

  /**
   * Sends `write` on the merge request `iid` of the project `projectId`, its answer decoded with
   * `answer`: the plugin's one door to write on GitLab, for the closed list of `domain/writes.ts`.
   * Sent once and never tried again: an unanswered write may have been taken.
   */
  const write = <A, I>(
    connection: Connection,
    projectId: number,
    iid: number,
    what: GitLabWrite,
    answer: Schema.Codec<A, I>,
  ): Effect.Effect<A, RemoteError> => {
    const request = requestOf(projectId, iid, what)
    return rest.write(connection, request.method, request.path, request.body, answer)
  }

  return {
    user,
    version,
    token,
    synced,
    fromBranch,
    readFull,
    readAll,
    stateOf,
    pipeline,
    commits,
    current,
    diffRefs,
    diffs,
    discussion,
    hasLabel,
    userId,
    write,
  }
}

export type Reader = ReturnType<typeof makeReader>
