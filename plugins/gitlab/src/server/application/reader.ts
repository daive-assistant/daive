import { VALUE_LIMITS } from "@daive/sdk/contracts"
import type { RemoteError } from "@daive/sdk/server"
import { Clock, Effect } from "effect"
import type { ListScope } from "../../shared/filter.ts"
import type {
  Discussion,
  MergeRequest,
  MergeRequestCommits,
  MergeRequestFacts,
  MergeRequestPipeline,
} from "../../shared/model.ts"
import { originOf } from "../../shared/reference.ts"
import type { Connection, GitLabRest } from "../adapters/rest.ts"
import { linkOfInstance, mergeRequestUrlOf, projectSegment } from "../domain/links.ts"
import {
  commitsOf,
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
  RestDiscussions,
  RestJobs,
  type RestMergeRequest,
  RestMergeRequest as RestMergeRequestSchema,
  RestMergeRequests,
  RestPipeline,
  RestProject,
  RestReviewers,
  RestToken,
  RestUser,
  RestVersion,
  threadFactsOf,
} from "../domain/rest.ts"

/** How many merge requests are read at once. */
const CONCURRENCY = 4

/** The pages of 100 a view I made reads: past them, the list says how many it shows. */
const VIEW_PAGES = 1

/** How long a project's default branch is kept before it is read again: it seldom changes. */
const DEFAULT_BRANCH_TTL = 60 * 60 * 1000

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

  /** My open merge requests and those I review: each once, with what GitLab says they total. */
  const lists = (connection: Connection, me: string) =>
    Effect.gen(function* () {
      const opened = { state: "opened", scope: "all", with_labels_details: "true" }
      const [authored, assigned, reviewing] = yield* Effect.all(
        [
          rest.list(connection, "/merge_requests", RestMergeRequests, {
            ...opened,
            author_username: me,
          }),
          rest.list(connection, "/merge_requests", RestMergeRequests, {
            ...opened,
            assignee_username: me,
          }),
          rest.list(connection, "/merge_requests", RestMergeRequests, {
            ...opened,
            reviewer_username: me,
          }),
        ],
        { concurrency: 3 },
      )
      const byId = new Map<number, RestMergeRequest>()
      for (const item of [...authored.items, ...assigned.items, ...reviewing.items]) {
        if (!byId.has(item.id)) byId.set(item.id, item)
      }
      const cut = (page: typeof authored) => (page.truncated ? page.total : null)
      const mineCut = [cut(authored), cut(assigned)].filter((one) => one !== null)
      return {
        items: [...byId.values()],
        totals: {
          mine: mineCut.length === 0 ? null : Math.max(...mineCut),
          toReview: cut(reviewing),
        },
      }
    })

  /**
   * The open merge requests of a view I made, as GitLab narrows them (`listScopeOf`): from a
   * project, else a group of that path, else every one I can see; one page of 100 at most, with
   * what GitLab says they total.
   */
  const viewList = (connection: Connection, scope: ListScope) =>
    Effect.gen(function* () {
      const params = {
        state: "opened",
        scope: "all",
        with_labels_details: "true",
        order_by: "updated_at",
        ...scope.params,
      }
      const listFrom = (path: string) =>
        rest.list(connection, path, RestMergeRequests, params, { maxPages: VIEW_PAGES })
      if (scope.path === null) return yield* listFrom("/merge_requests")
      const segment = projectSegment(scope.path)
      return yield* listFrom(`/projects/${segment}/merge_requests`).pipe(
        Effect.catchIf(
          (error) => error.reason === "missing",
          () => listFrom(`/groups/${segment}/merge_requests`),
        ),
        // Neither a project nor a group of that path: the view holds none.
        Effect.catchIf(
          (error) => error.reason === "missing",
          () => Effect.succeed({ items: [], total: 0, truncated: false }),
        ),
      )
    })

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
          diffStats: rest.list(connection, `${path}/diffs`, RestDiffs).pipe(
            Effect.map((page) => (page.truncated ? null : diffStatsOf(page.items))),
            Effect.catchIf(
              (error) =>
                error.reason === "missing" ||
                error.reason === "forbidden" ||
                error.reason === "unexpected",
              () => Effect.succeed(null),
            ),
          ),
          discussions: rest.list(connection, `${path}/discussions`, RestDiscussions),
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
          const [head, jobs] = yield* Effect.all(
            [
              rest.get(connection, base, RestPipeline),
              rest.list(connection, `${base}/jobs`, RestJobs, { include_retried: "false" }).pipe(
                Effect.map((page) => ({ items: page.items, truncated: page.truncated })),
                Effect.catchIf(
                  (error) => error.reason === "forbidden",
                  () => Effect.succeed(null),
                ),
              ),
            ],
            { concurrency: 2 },
          )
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
    rest.list(connection, `${mergeRequestPath(projectId, iid)}/commits`, RestCommits).pipe(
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

  return {
    user,
    version,
    token,
    lists,
    viewList,
    readFull,
    readAll,
    stateOf,
    pipeline,
    commits,
  }
}

export type Reader = ReturnType<typeof makeReader>
