import { type DataSourceStatus, RemoteFailed } from "@daive/sdk/contracts"
import {
  type Connection,
  PluginSettings,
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
  type GitLabState,
  MergeRequestCommits,
  type MergeRequestDetail,
  type MergeRequestItem,
  MergeRequestPipeline,
  type MergeRequestView,
} from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import type { Connection as GitLabConnection } from "../adapters/rest.ts"
import { isPipelineGoing } from "../domain/freshness.ts"
import { pipelineOf } from "../domain/rest.ts"
import {
  byActivity,
  discussionOf,
  itemOf,
  type MergeRequestRow,
  mergeRequestRowOf,
  pipelineRowIdOf,
  pipelineRowOf,
} from "../domain/rows.ts"
import { blocksOf, stageInfos, stageOf, stagesOf, VIEWS } from "../domain/stages.ts"
import { workspaceFor } from "../domain/workspace.ts"
import { MINE_KEY } from "../store.ts"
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

/**
 * What the plugin's pages read: the views and their merge requests from the store, a merge
 * request by its reference, its pipeline and its commits. Only reads GitLab.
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
              workspace: workspaceFor(mr.project, all),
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
            return { found, now }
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
            const owner = { kind: "merge_request", id: held.row.id }
            const discussions = (yield* store.rows({ kind: "discussion", owner }))
              .map(discussionOf)
              .filter((one) => one !== null)
            return yield* detailOf(
              {
                mergeRequest: held.found.mergeRequest,
                description: held.found.description,
                descriptionCut: held.found.descriptionCut,
                facts: held.found.facts,
                discussionsCut: held.found.discussionsCut,
                // The store keeps no order: GitLab's is by their first note.
                discussions: [...discussions].sort((a, b) =>
                  (a.notes[0]?.createdAt ?? "").localeCompare(b.notes[0]?.createdAt ?? ""),
                ),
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

        const pipelineByReference = Effect.fn("gitlab.GitLab.pipelineByReference")(function* (
          ask: MergeRequestAsk,
        ) {
          const held = yield* rowByReference(ask)
          // No head pipeline: nothing to read.
          if (held !== null && held.found.pipelineId === null) return pipelineOf(null, null)
          if (held === null || held.found.pipelineId === null) {
            const gitlab = yield* connection.current
            const { found } = yield* readNow(ask)
            return yield* reader
              .pipeline(gitlab, found.mergeRequest.projectId, found.pipelineId)
              .pipe(Effect.mapError((error) => connection.failedOf(error, missing)))
          }
          const pipelineId = held.found.pipelineId
          const projectId = held.found.project
          const readDirect = Effect.gen(function* () {
            const gitlab = yield* connection.current
            return yield* reader
              .pipeline(gitlab, projectId, pipelineId)
              .pipe(Effect.mapError((error) => connection.failedOf(error, missing)))
          })
          // A pipeline that runs is read now: its jobs move without its row.
          if (isPipelineGoing(held.found.mergeRequest.pipeline)) return yield* readDirect
          const lazy = yield* store
            .lazy("pipeline", pipelineRowIdOf(String(held.row.id), pipelineId), "jobs")
            .pipe(Effect.mapError((error) => failedOfSource(error)))
          const value = Option.flatMap(lazy, Schema.decodeUnknownOption(MergeRequestPipeline))
          return Option.isSome(value) ? value.value : yield* readDirect
        })

        const commitsByReference = Effect.fn("gitlab.GitLab.commitsByReference")(function* (
          ask: MergeRequestAsk,
        ) {
          const held = yield* rowByReference(ask)
          const readDirect = Effect.gen(function* () {
            const gitlab = yield* connection.current
            const projectId =
              held?.found.project ?? (yield* readNow(ask)).found.mergeRequest.projectId
            return yield* reader
              .commits(gitlab, projectId, ask.iid)
              .pipe(Effect.mapError((error) => connection.failedOf(error, missing)))
          })
          if (held === null) return yield* readDirect
          const lazy = yield* store
            .lazy("merge_request", held.row.id, "commits")
            .pipe(Effect.mapError((error) => failedOfSource(error)))
          const value = Option.flatMap(lazy, Schema.decodeUnknownOption(MergeRequestCommits))
          return Option.isSome(value) ? value.value : yield* readDirect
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

        const statuses = Stream.zipLatestAll(sources.mine.statuses, sources.view.statuses).pipe(
          Stream.map(([mine, view]) => [...mine, ...view]),
        )

        const rowsOfViews = views.changes.pipe(
          Stream.switchMap((made) =>
            Stream.zipLatestAll(
              store.watch({ kind: "merge_request", source: { name: "mine", key: MINE_KEY } }),
              ...made.map((one) =>
                store.watch({ kind: "merge_request", source: { name: "view", key: one.made.id } }),
              ),
            ).pipe(Stream.map(([mine, ...byView]) => ({ made, mine, byView }))),
          ),
        )

        const state: Stream.Stream<GitLabState> = Stream.zipLatestAll(
          configured,
          rowsOfViews,
          SubscriptionRef.changes(sources.me),
          filters.changes,
          SubscriptionRef.changes(sources.totals),
          statuses,
        ).pipe(
          Stream.map(([config, rows, me, madeFilters, totals, all]): GitLabState => {
            if (config.connection === null) return { _tag: "NotConfigured" }
            const now = config.settings
            const filtered = filtersOf(me)
            const itemsOf = (held: ReadonlyArray<Row>) =>
              held.flatMap((row) => {
                const found = decoded(row)
                return found === null || found.mergeRequest.state !== "opened"
                  ? []
                  : [itemOf(found, row.fetchedAt, now, filtered)]
              })
            const statusOf = (source: string, key: string): DataSourceStatus | null =>
              all.find((one) => one.source === source && one.key === key) ?? null
            const mine = itemsOf(rows.mine)
            const fixed = VIEWS.map(
              (view): MergeRequestView => ({
                view,
                items: mine
                  .filter((item) =>
                    view.id === "mine"
                      ? item.mergeRequest.role === "mine"
                      : item.mergeRequest.role === "review",
                  )
                  .sort(byActivity),
                total: totals[view.id] ?? null,
                status: statusOf("mine", MINE_KEY),
              }),
            )
            const custom = rows.made.map((one, index): MergeRequestView => {
              const items = itemsOf(rows.byView[index] ?? []).filter((item) =>
                filterMatches(
                  one.filter,
                  subjectOf(item.mergeRequest, stagesOf(item.mergeRequest, now)),
                  me,
                ),
              )
              return {
                view: viewInfoOf(one.made),
                items: items.sort(byActivity),
                total: totals[one.made.id] ?? null,
                status: statusOf("view", one.made.id),
              }
            })
            return {
              _tag: "Ready",
              views: [...fixed, ...custom],
              stages: stageInfos(now),
              origin: new URL(config.connection.url).origin,
              readyLabel: now.readyLabel,
              customViews: rows.made.map((one) => one.made),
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
        })
      }),
    )
}
