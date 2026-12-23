import { RemoteFailed } from "@daive/sdk/contracts"
import {
  type Connection,
  PluginSettings,
  type RemoteError,
  type Row,
  SourceFailed,
  Store,
  Workspaces,
} from "@daive/sdk/server"
import {
  Clock,
  Context,
  Effect,
  Latch,
  Layer,
  Option,
  Schema,
  Stream,
  SubscriptionRef,
} from "effect"
import { GitLabMessages } from "../../messages.ts"
import { filterMatches, subjectOf } from "../../shared/filter.ts"
import {
  type Discussion,
  type GitLabState,
  MergeRequestCommits,
  type MergeRequestDetail,
  type MergeRequestItem,
  MergeRequestPipeline,
  type MergeRequestView,
  type PipelineJob,
} from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import { SYNCED_KEY } from "../../shared/store.ts"
import type { Connection as GitLabConnection } from "../adapters/rest.ts"
import { isPipelineGoing } from "../domain/freshness.ts"
import { failedJobsMarkdown, readForModel } from "../domain/markdown.ts"
import {
  headPipelineIdOf,
  pipelineOf,
  type RestDiffs,
  type RestDiscussion,
  type RestMergeRequest,
} from "../domain/rest.ts"
import type { DiffRefs } from "../domain/review.ts"
import {
  byActivity,
  discussionOf,
  itemOf,
  type MergeRequestRow,
  mergeRequestRowOf,
  mergeRequestRowOfRead,
  pipelineRowIdOf,
  pipelineRowOf,
} from "../domain/rows.ts"
import { blocksOf, stageInfos, stageOf, stagesOf, VIEWS, viewOf } from "../domain/stages.ts"
import { workspaceFor } from "../domain/workspace.ts"
import type { GitLabWrite } from "../domain/writes.ts"
import type { FullRead, Reader } from "./reader.ts"
import { type GitLabSettings, readSettings } from "./settings.ts"
import type { Sources } from "./sources.ts"
import { type Filters, idsOf, type Views, viewInfoOf } from "./views.ts"

/** How many merge requests the palette is given at most. */
const MATCHES = 20

/** What the page asks for a merge request: by its reference. */
export interface MergeRequestAsk {
  readonly project: string
  readonly iid: number
}

/** Everything a session reads of a merge request (`gitlab.read_merge_request`). */
export interface ForOperation {
  /** The merge request as Markdown for a model. */
  readonly markdown: string
  readonly discussions: ReadonlyArray<Discussion>
  /** Its commits' titles, newest first; none when the token may not read them. */
  readonly commitTitles: ReadonlyArray<string>
  /** `null` while GitLab computes its diff. */
  readonly diffRefs: DiffRefs | null
}

/**
 * What the plugin's pages and its target kind read: the views and their merge requests from the
 * store, a merge request by its reference or by its id, its pipeline, its commits, its threads,
 * the store first; what a write checks just before it leaves. One door to write: `write`, which
 * the plugin's functions and its review send through.
 */
export class GitLab extends Context.Service<
  GitLab,
  {
    /** The views and their merge requests, at once and on every change. */
    readonly state: Stream.Stream<GitLabState>
    readonly byReference: (
      ask: MergeRequestAsk & { readonly fresh?: boolean | undefined },
    ) => Effect.Effect<MergeRequestDetail, RemoteFailed>
    readonly pipelineByReference: (
      ask: MergeRequestAsk,
    ) => Effect.Effect<MergeRequestPipeline, RemoteFailed>
    readonly commitsByReference: (
      ask: MergeRequestAsk,
    ) => Effect.Effect<MergeRequestCommits, RemoteFailed>
    readonly matches: (query: string) => Effect.Effect<ReadonlyArray<MergeRequestItem>>
    /**
     * The merge request of GitLab's global id `id`, as the catalog holds it: the store's row, or,
     * for one opened by its reference that the store does not hold yet, read now. `null` when
     * neither knows it: GitLab reads no merge request by its global id.
     */
    readonly entity: (id: string) => Effect.Effect<MergeRequestRow | null, RemoteFailed>
    /**
     * The global id of the merge request of a reference: the store's, or read now (and followed,
     * as its page would). `null` when GitLab knows none, or while it is not configured.
     */
    readonly idOf: (ask: MergeRequestAsk) => Effect.Effect<string | null, RemoteFailed>
    /** The same from the store alone: nothing is read nor followed. */
    readonly heldIdOf: (ask: MergeRequestAsk) => Effect.Effect<string | null>
    /**
     * The references of the open merge requests of `project` from `branch` (`into` one, if
     * given), read now: a branch may have several, each into another one.
     */
    readonly fromBranch: (
      project: string,
      branch: string,
      into: string | null,
    ) => Effect.Effect<ReadonlyArray<MergeRequestAsk>, RemoteFailed>
    /** Its discussions in GitLab's order: the store's when it holds the merge request, else read now. */
    readonly discussionsOf: (
      mr: MergeRequestRow,
    ) => Effect.Effect<ReadonlyArray<Discussion>, RemoteFailed>
    /** Its head pipeline and its jobs: the store's while it is over, else read now. */
    readonly pipelineOf: (mr: MergeRequestRow) => Effect.Effect<MergeRequestPipeline, RemoteFailed>
    /** Its commits, newest first: the store's, else read now. */
    readonly commitsOf: (mr: MergeRequestRow) => Effect.Effect<MergeRequestCommits, RemoteFailed>
    /** Everything a session reads of it, the store first. */
    readonly forOperation: (mr: MergeRequestRow) => Effect.Effect<ForOperation, RemoteFailed>
    /** The SHAs of its diff, read now: a comment on a line is positioned against them. */
    readonly diffRefs: (mr: MergeRequestRow) => Effect.Effect<DiffRefs | null, RemoteFailed>
    /**
     * The files it changes, read now, with the SHAs they are between; `null` while GitLab has no
     * diff for it: still being computed, or no commit.
     */
    readonly diffOf: (mr: MergeRequestRow) => Effect.Effect<
      {
        readonly refs: DiffRefs
        readonly items: RestDiffs
        readonly truncated: boolean
      } | null,
      RemoteFailed
    >
    /**
     * It read from GitLab now, as its row would hold it: what a function gives when asked `fresh`.
     * The store is left as it is.
     */
    readonly readAgain: (mr: MergeRequestRow) => Effect.Effect<MergeRequestRow, RemoteFailed>
    /** Its head pipeline and its jobs, read now: what a job is played from. */
    readonly pipelineNow: (
      mr: MergeRequestRow,
    ) => Effect.Effect<MergeRequestPipeline, RemoteError | RemoteFailed>
    /** The pipeline `job`, one of its trigger jobs, started, and its jobs, read now. */
    readonly childPipelineNow: (
      mr: MergeRequestRow,
      job: PipelineJob,
    ) => Effect.Effect<MergeRequestPipeline, RemoteError | RemoteFailed>
    /** It, as GitLab says it now: what a write checks just before it leaves. */
    readonly current: (
      mr: MergeRequestRow,
    ) => Effect.Effect<RestMergeRequest, RemoteError | RemoteFailed>
    /** Its discussion `id`; `missing` when it is not one of its own. */
    readonly discussion: (
      mr: MergeRequestRow,
      id: string,
    ) => Effect.Effect<RestDiscussion, RemoteError | RemoteFailed>
    /** Whether its project, or one of its groups, has the label `name` as it is written. */
    readonly hasLabel: (
      mr: MergeRequestRow,
      name: string,
    ) => Effect.Effect<boolean, RemoteError | RemoteFailed>
    /** The id of the user `username`, `null` when GitLab knows none. */
    readonly userId: (username: string) => Effect.Effect<number | null, RemoteError | RemoteFailed>
    /**
     * The one door to write on GitLab: sends `what` on it once, never again, its answer decoded
     * with `answer`. Marked as Daive's own doing (`DataSourceHandle.writing`): the sync's next
     * read reads the row again, and what it finds changed on it tells nobody. Its error is
     * GitLab's own, for the function to say.
     */
    readonly write: <A, I>(
      mr: MergeRequestRow,
      what: GitLabWrite,
      answer: Schema.Codec<A, I>,
    ) => Effect.Effect<A, RemoteError | RemoteFailed>
  }
>()("@daive/plugin-gitlab/GitLab") {
  static readonly make = (input: {
    readonly reader: Reader
    readonly connection: Connection<GitLabConnection>
    readonly sources: Sources
    readonly views: Views
    readonly filters: Filters
  }) =>
    Layer.effect(
      GitLab,
      Effect.gen(function* () {
        const { reader, connection, sources, views, filters } = input
        const store = yield* Store
        const settings = yield* PluginSettings
        const workspaces = yield* Workspaces
        const withSettings = Effect.provideService(PluginSettings, settings)
        const read = <A, E>(effect: Effect.Effect<A, E, PluginSettings>) => withSettings(effect)

        // A row that no longer decodes was written by an older plugin: the store is read again,
        // once, telling nobody.
        const stale = Latch.makeUnsafe(false)
        yield* stale.await.pipe(Effect.andThen(store.rebuild), Effect.forkScoped)
        const decoded = (row: Row): MergeRequestRow | null => {
          const found = mergeRequestRowOf(row)
          if (found === null) Latch.openUnsafe(stale)
          return found
        }

        /** A lazy read that failed, as the page's RPCs say it. */
        const failedOfSource = (error: SourceFailed) =>
          new RemoteFailed({
            message: error.message,
            reason: error.transport ? "unreachable" : "failed",
          })

        // ——— Lazy values ———

        yield* store.lazyReader("merge_request", "commits", (row) =>
          Effect.gen(function* () {
            const found = decoded(row)
            if (found === null) {
              return yield* new SourceFailed({
                message: GitLabMessages.text("read.missing"),
                transport: false,
              })
            }
            const gitlab = yield* connection.current.pipe(
              Effect.mapError(
                (error) => new SourceFailed({ message: error.message, transport: false }),
              ),
            )
            const commits = yield* reader
              .commits(gitlab, found.project, found.iid)
              .pipe(Effect.mapError(connection.sourceFailedOf))
            return Schema.encodeSync(MergeRequestCommits)(commits)
          }),
        )

        yield* store.lazyReader("pipeline", "jobs", (row) =>
          Effect.gen(function* () {
            const found = pipelineRowOf(row)
            if (found === null) {
              return yield* new SourceFailed({
                message: GitLabMessages.text("read.missing"),
                transport: false,
              })
            }
            const gitlab = yield* connection.current.pipe(
              Effect.mapError(
                (error) => new SourceFailed({ message: error.message, transport: false }),
              ),
            )
            const pipeline = yield* reader
              .pipeline(gitlab, found.projectId, found.pipelineId)
              .pipe(Effect.mapError(connection.sourceFailedOf))
            return Schema.encodeSync(MergeRequestPipeline)(pipeline)
          }),
        )

        // ——— A merge request by its reference ———

        const missing = GitLabMessages.text("read.missing")

        /**
         * The merge requests read by their reference since the plugin started, by id: GitLab
         * reads none by its global id, so the catalog finds one the store does not hold yet here.
         */
        const met = new Map<string, MergeRequestAsk>()

        const rowByReference = (ask: MergeRequestAsk) =>
          store.rows({ kind: "merge_request", where: { reference: referenceOf(ask) } }).pipe(
            Effect.map((rows) => {
              for (const row of rows) {
                const found = decoded(row)
                if (found !== null) return { row, found }
              }
              return null
            }),
          )

        const detailOf = (
          read: Omit<FullRead, "pipelineId">,
          readAt: number,
          now: GitLabSettings,
        ): Effect.Effect<MergeRequestDetail> =>
          Effect.gen(function* () {
            const mr = read.mergeRequest
            const all = yield* workspaces.list
            return {
              mergeRequest: mr,
              stage: stageOf(mr, now),
              blocks: blocksOf(mr, now),
              description: read.description,
              descriptionCut: read.descriptionCut,
              facts: read.facts,
              discussions: read.discussions,
              discussionsCut: read.discussionsCut,
              workspace: workspaceFor(mr, all),
              readAt,
            }
          })

        /** Reads it from GitLab now. */
        const readNow = (ask: MergeRequestAsk) =>
          Effect.gen(function* () {
            const gitlab = yield* connection.current
            const now = yield* read(readSettings)
            const user = yield* SubscriptionRef.get(sources.me)
            const me =
              user ??
              (yield* reader.user(gitlab).pipe(
                Effect.map((found) => found.username),
                Effect.mapError((error) => connection.failedOf(error)),
              ))
            const found = yield* reader
              .readFull({
                connection: gitlab,
                project: ask.project,
                iid: ask.iid,
                me,
                serviceAccounts: now.serviceAccounts,
              })
              .pipe(Effect.mapError((error) => connection.failedOf(error, missing)))
            if (found === null) {
              return yield* new RemoteFailed({ message: missing, reason: "missing" })
            }
            met.set(found.mergeRequest.id, { project: ask.project, iid: ask.iid })
            return { found, now, me }
          })

        const byReference = Effect.fn("gitlab.GitLab.byReference")(function* (
          ask: MergeRequestAsk & { readonly fresh?: boolean | undefined },
        ) {
          const reference = referenceOf(ask)
          // Followed once it was read: a reference to nothing opens nothing.
          const follow = sources.follow(reference, ask.project, ask.iid)
          const held = ask.fresh === true ? null : yield* rowByReference(ask)
          if (held !== null) {
            yield* follow
            const now = yield* read(readSettings)
            const discussions = yield* heldDiscussions(String(held.row.id))
            return yield* detailOf(
              {
                mergeRequest: held.found.mergeRequest,
                description: held.found.description,
                descriptionCut: held.found.descriptionCut,
                facts: held.found.facts,
                discussionsCut: held.found.discussionsCut,
                discussions,
              },
              held.row.fetchedAt,
              now,
            )
          }
          const { found, now } = yield* readNow(ask)
          yield* follow
          // What GitLab said now, not the row: the page's Refresh shows what it just read.
          return yield* detailOf(found, yield* Clock.currentTimeMillis, now)
        })

        /** The head pipeline of a merge request the store holds or that was read now. */
        const pipelineOfRow = (found: MergeRequestRow) =>
          Effect.gen(function* () {
            const pipelineId = found.pipelineId
            // No head pipeline: nothing to read.
            if (pipelineId === null) return pipelineOf(null, null)
            const readDirect = Effect.gen(function* () {
              const gitlab = yield* connection.current
              return yield* reader
                .pipeline(gitlab, found.project, pipelineId)
                .pipe(Effect.mapError((error) => connection.failedOf(error, missing)))
            })
            // A pipeline that runs is read now: its jobs move without its row.
            if (isPipelineGoing(found.mergeRequest.pipeline)) return yield* readDirect
            const lazy = yield* store
              .lazy("pipeline", pipelineRowIdOf(found.mergeRequest.id, pipelineId), "jobs")
              .pipe(Effect.mapError((error) => failedOfSource(error)))
            const value = Option.flatMap(lazy, Schema.decodeUnknownOption(MergeRequestPipeline))
            return Option.isSome(value) ? value.value : yield* readDirect
          })

        /** The commits of a merge request the store holds or that was read now. */
        const commitsOfRow = (found: MergeRequestRow) =>
          Effect.gen(function* () {
            const readDirect = Effect.gen(function* () {
              const gitlab = yield* connection.current
              return yield* reader
                .commits(gitlab, found.project, found.iid)
                .pipe(Effect.mapError((error) => connection.failedOf(error, missing)))
            })
            const lazy = yield* store
              .lazy("merge_request", found.mergeRequest.id, "commits")
              .pipe(Effect.mapError((error) => failedOfSource(error)))
            const value = Option.flatMap(lazy, Schema.decodeUnknownOption(MergeRequestCommits))
            return Option.isSome(value) ? value.value : yield* readDirect
          })

        const pipelineByReference = Effect.fn("gitlab.GitLab.pipelineByReference")(function* (
          ask: MergeRequestAsk,
        ) {
          const held = yield* rowByReference(ask)
          if (held !== null) return yield* pipelineOfRow(held.found)
          const gitlab = yield* connection.current
          const { found } = yield* readNow(ask)
          return yield* reader
            .pipeline(gitlab, found.mergeRequest.projectId, found.pipelineId)
            .pipe(Effect.mapError((error) => connection.failedOf(error, missing)))
        })

        const commitsByReference = Effect.fn("gitlab.GitLab.commitsByReference")(function* (
          ask: MergeRequestAsk,
        ) {
          const held = yield* rowByReference(ask)
          if (held !== null) return yield* commitsOfRow(held.found)
          const gitlab = yield* connection.current
          const { found } = yield* readNow(ask)
          return yield* reader
            .commits(gitlab, found.mergeRequest.projectId, ask.iid)
            .pipe(Effect.mapError((error) => connection.failedOf(error, missing)))
        })

        // ——— What the target kind and its operations read, and the one write ———

        /** The store's discussions of a merge request, in GitLab's order: by their first note. */
        const heldDiscussions = (id: string) =>
          store.rows({ kind: "discussion", owner: { kind: "merge_request", id } }).pipe(
            Effect.map((rows) =>
              rows
                .map(discussionOf)
                .filter((one) => one !== null)
                .sort((a, b) =>
                  (a.notes[0]?.createdAt ?? "").localeCompare(b.notes[0]?.createdAt ?? ""),
                ),
            ),
          )

        /** Whether the store holds the merge request `id`. */
        const holds = (id: string) => store.get("merge_request", id).pipe(Effect.map(Option.isSome))

        const askOf = (found: MergeRequestRow): MergeRequestAsk => ({
          project: found.mergeRequest.project,
          iid: found.iid,
        })

        const entity = Effect.fn("gitlab.GitLab.entity")(function* (id: string) {
          const held = yield* store.get("merge_request", id)
          if (Option.isSome(held)) {
            const found = decoded(held.value)
            if (found !== null) return found
          }
          const place = met.get(id)
          if (place === undefined) return null
          const { found, me } = yield* readNow(place)
          return mergeRequestRowOfRead({ ...found, summary: "" }, me)
        })

        const heldIdOf = Effect.fn("gitlab.GitLab.heldIdOf")(function* (ask: MergeRequestAsk) {
          return (yield* rowByReference(ask))?.found.mergeRequest.id ?? null
        })

        const idOf = Effect.fn("gitlab.GitLab.idOf")(function* (ask: MergeRequestAsk) {
          const held = yield* heldIdOf(ask)
          if (held !== null) return held
          if ((yield* connection.optional) === null) return null
          const read = yield* readNow(ask).pipe(
            Effect.map((one) => one.found.mergeRequest.id),
            Effect.catchIf(
              (failed) => failed.reason === "missing",
              () => Effect.succeed(null),
            ),
          )
          if (read !== null) yield* sources.follow(referenceOf(ask), ask.project, ask.iid)
          return read
        })

        const fromBranch = Effect.fn("gitlab.GitLab.fromBranch")(function* (
          project: string,
          branch: string,
          into: string | null,
        ) {
          const gitlab = yield* connection.current
          const iids = yield* reader
            .fromBranch(gitlab, project, branch, into)
            .pipe(Effect.mapError((error) => connection.failedOf(error, missing)))
          return iids.map((iid) => ({ project, iid }))
        })

        const discussionsOf = Effect.fn("gitlab.GitLab.discussionsOf")(function* (
          mr: MergeRequestRow,
        ) {
          const id = mr.mergeRequest.id
          if (yield* holds(id)) return yield* heldDiscussions(id)
          return (yield* readNow(askOf(mr))).found.discussions
        })

        const pipelineOfEntity = Effect.fn("gitlab.GitLab.pipelineOf")(function* (
          mr: MergeRequestRow,
        ) {
          return yield* pipelineOfRow(mr)
        })

        const commitsOf = Effect.fn("gitlab.GitLab.commitsOf")(function* (mr: MergeRequestRow) {
          return yield* commitsOfRow(mr)
        })

        const diffRefs = Effect.fn("gitlab.GitLab.diffRefs")(function* (mr: MergeRequestRow) {
          const gitlab = yield* connection.current
          return yield* reader
            .diffRefs(gitlab, mr.project, mr.iid)
            .pipe(Effect.mapError((error) => connection.failedOf(error, missing)))
        })

        const diffOf = Effect.fn("gitlab.GitLab.diffOf")(function* (mr: MergeRequestRow) {
          const gitlab = yield* connection.current
          const [refs, { items, truncated }] = yield* Effect.all(
            [reader.diffRefs(gitlab, mr.project, mr.iid), reader.diffs(gitlab, mr.project, mr.iid)],
            { concurrency: 2 },
          ).pipe(Effect.mapError((error) => connection.failedOf(error, missing)))
          return refs === null ? null : { refs, items, truncated }
        })

        const forOperation = Effect.fn("gitlab.GitLab.forOperation")(function* (
          mr: MergeRequestRow,
        ) {
          const [discussions, pipeline, commits, refs] = yield* Effect.all(
            [
              discussionsOf(mr),
              // Jobs the token may not read, or a pipeline GitLab lost: said without them.
              pipelineOfRow(mr).pipe(
                Effect.map((found): MergeRequestPipeline | null => found),
                Effect.catchIf(
                  (failed) => failed.reason === "missing",
                  () => Effect.succeed(null),
                ),
              ),
              commitsOfRow(mr).pipe(
                Effect.map((found) => found.commits.map((commit) => commit.title)),
                Effect.catchIf(
                  (failed) => failed.reason === "missing",
                  () => Effect.succeed([]),
                ),
              ),
              diffRefs(mr),
            ],
            { concurrency: 4 },
          )
          const jobs =
            pipeline === null || pipeline.pipeline === null || !pipeline.readable
              ? null
              : failedJobsMarkdown(pipeline.jobs)
          return {
            markdown: readForModel({
              mergeRequest: mr.mergeRequest,
              description: mr.description,
              discussions,
              failedJobs: jobs,
            }),
            discussions,
            commitTitles: commits,
            diffRefs: refs,
          } satisfies ForOperation
        })

        const readAgain = Effect.fn("gitlab.GitLab.readAgain")(function* (mr: MergeRequestRow) {
          const { found, me } = yield* readNow(askOf(mr))
          return mergeRequestRowOfRead({ ...found, summary: "" }, me)
        })

        const current = Effect.fn("gitlab.GitLab.current")(function* (mr: MergeRequestRow) {
          const gitlab = yield* connection.current
          return yield* reader.current(gitlab, mr.project, mr.iid)
        })

        const pipelineNow = Effect.fn("gitlab.GitLab.pipelineNow")(function* (mr: MergeRequestRow) {
          const gitlab = yield* connection.current
          // Its head pipeline now: a new push may have started another since its row was read.
          const head = headPipelineIdOf(yield* reader.current(gitlab, mr.project, mr.iid))
          return yield* reader.pipeline(gitlab, mr.project, head)
        })

        const childPipelineNow = Effect.fn("gitlab.GitLab.childPipelineNow")(function* (
          mr: MergeRequestRow,
          job: PipelineJob,
        ) {
          const gitlab = yield* connection.current
          return yield* reader.pipeline(
            gitlab,
            job.child?.project ?? mr.project,
            job.child?.id ?? null,
          )
        })

        const discussion = Effect.fn("gitlab.GitLab.discussion")(function* (
          mr: MergeRequestRow,
          id: string,
        ) {
          const gitlab = yield* connection.current
          return yield* reader.discussion(gitlab, mr.project, mr.iid, id)
        })

        const hasLabel = Effect.fn("gitlab.GitLab.hasLabel")(function* (
          mr: MergeRequestRow,
          name: string,
        ) {
          const gitlab = yield* connection.current
          return yield* reader.hasLabel(gitlab, mr.project, name)
        })

        const userId = Effect.fn("gitlab.GitLab.userId")(function* (username: string) {
          const gitlab = yield* connection.current
          return yield* reader.userId(gitlab, username)
        })

        const write = Effect.fn("gitlab.GitLab.write")(function* <A, I>(
          mr: MergeRequestRow,
          what: GitLabWrite,
          answer: Schema.Codec<A, I>,
        ) {
          const gitlab = yield* connection.current
          const id = mr.mergeRequest.id
          // Sent once: an unanswered write may have been taken, and is never tried again.
          return yield* sources.synced.writing(
            "merge_request",
            id,
            reader.write(gitlab, mr.project, mr.iid, what, answer),
          )
        })

        const matches = Effect.fn("gitlab.GitLab.matches")(function* (query: string) {
          const wanted = query.trim().toLowerCase()
          const now = yield* read(readSettings)
          const me = yield* SubscriptionRef.get(sources.me)
          const rows = yield* store.rows({ kind: "merge_request", where: { state: "opened" } })
          const items = rows.flatMap((row) => {
            const found = decoded(row)
            if (found === null) return []
            const mr = found.mergeRequest
            const hit =
              wanted === "" ||
              [referenceOf(mr), mr.title, mr.sourceBranch, mr.author].some((text) =>
                text.toLowerCase().includes(wanted),
              )
            return hit ? [itemOf(found, row.fetchedAt, now, filtersOf(me))] : []
          })
          return [...items].sort(byActivity).slice(0, MATCHES)
        })

        // ——— The views ———

        const filtersOf =
          (me: string | null) =>
          (mr: MergeRequestItem["mergeRequest"], stages: ReadonlyArray<string>) =>
            idsOf(filters, mr, stages, me)

        const configured = Stream.merge(
          Stream.merge(settings.changes, settings.secretsChanges),
          connection.changes,
        ).pipe(
          Stream.mapEffect(() =>
            Effect.all({
              connection: connection.optional,
              settings: read(readSettings),
            }),
          ),
        )

        const syncedRows = store.watch({
          kind: "merge_request",
          source: { name: "synced", key: SYNCED_KEY },
        })

        // The views filter the synced rows here, with the matcher the view editor previews with:
        // a view reads nothing of GitLab.
        const state: Stream.Stream<GitLabState> = Stream.zipLatestAll(
          configured,
          syncedRows,
          views.changes,
          SubscriptionRef.changes(sources.me),
          filters.changes,
          SubscriptionRef.changes(sources.cut),
          sources.synced.statuses,
        ).pipe(
          Stream.map(([config, rows, made, me, madeFilters, cut, all]): GitLabState => {
            if (config.connection === null) return { _tag: "NotConfigured" }
            const now = config.settings
            const filtered = filtersOf(me)
            const synced = rows
              .flatMap((row) => {
                const found = decoded(row)
                return found === null || found.mergeRequest.state !== "opened"
                  ? []
                  : [itemOf(found, row.fetchedAt, now, filtered)]
              })
              .sort(byActivity)
            const status = all.find((one) => one.key === SYNCED_KEY) ?? null
            const fixed = VIEWS.map(
              (view): MergeRequestView => ({
                view,
                items: synced.filter((item) => viewOf(item.mergeRequest) === view.id),
                status,
              }),
            )
            const custom = made.map(
              (one): MergeRequestView => ({
                view: viewInfoOf(one.made),
                items: synced.filter((item) =>
                  filterMatches(
                    one.filter,
                    subjectOf(item.mergeRequest, stagesOf(item.mergeRequest, now)),
                    me,
                  ),
                ),
                status,
              }),
            )
            return {
              _tag: "Ready",
              views: [...fixed, ...custom],
              synced,
              cut,
              stages: stageInfos(now),
              origin: new URL(config.connection.url).origin,
              readyLabel: now.readyLabel,
              customViews: made.map((one) => one.made),
              filters: madeFilters.map((one) => one.made),
              me,
            }
          }),
        )

        return GitLab.of({
          state,
          byReference,
          pipelineByReference,
          commitsByReference,
          matches,
          entity,
          idOf,
          heldIdOf,
          fromBranch,
          discussionsOf,
          pipelineOf: pipelineOfEntity,
          commitsOf,
          forOperation,
          diffRefs,
          diffOf,
          readAgain,
          pipelineNow,
          childPipelineNow,
          current,
          discussion,
          hasLabel,
          userId,
          write,
        })
      }),
    )
}
