import type { RemoteFailed } from "@daive/sdk/contracts"
import {
  type Applied,
  type Connection,
  type DataSourceHandle,
  Journal,
  type KindChanges,
  Notifications,
  type PluginSettings,
  type ReadContext,
  type RemoteError,
  type Row,
  type RowRef,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import type { Scope } from "effect"
import {
  Clock,
  Duration,
  Effect,
  Option,
  Schedule,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { GitLabMessages } from "../../messages.ts"
import { filterMatches, listScopeOf, parseFilter, subjectOf } from "../../shared/filter.ts"
import type { Discussion, MergeRequest, SyncCut } from "../../shared/model.ts"
import { GitLabPlugin } from "../../shared/plugin.ts"
import {
  type MergeRequestReference,
  mergeRequestRouteOf,
  originOf,
  referenceOf,
} from "../../shared/reference.ts"
import { SYNCED_KEY } from "../../shared/store.ts"
import type { Connection as GitLabConnection } from "../adapters/rest.ts"
import { type Activity, activityOf } from "../domain/activity.ts"
import {
  type Baseline,
  type BaselineItem,
  baselineItemOf,
  type Change,
  changesBetween,
  type Departure,
} from "../domain/baseline.ts"
import { canKeep, isFullRead, type KeptRead, summaryOf } from "../domain/freshness.ts"
import {
  batchOf,
  discussionOf,
  type MergeRequestRow,
  mergeRequestRowOf,
  type ReadEntry,
  rowsBatchOf,
} from "../domain/rows.ts"
import { stagesOf } from "../domain/stages.ts"
import type { FullRead, Kept, Reader } from "./reader.ts"
import { readSettings } from "./settings.ts"

/**
 * The plugin's data sources and their instances: what of GitLab the store reads, and what a read
 * that changed something tells (an event in the journal, a notification).
 *
 * - `synced` (`SYNCED_KEY`): the open merge requests the sync queries of the settings keep. Each
 *   query is one GitLab list, narrowed by what GitLab can narrow (`listScopeOf`); a merge request
 *   is kept once read when it passes one of the queries, as the views' matcher says
 *   (`filterMatches`). The views I make read nothing: they filter these rows. It holds too what my
 *   spaces follow (`ask`): the open merge requests of whole projects, and some one by one, whoever
 *   wrote them.
 * - `opened`, by reference: a merge request whose page I read and that the sync does not hold;
 *   closed once the sync holds it, or once its page has not been read for a day. `OPENED_MAX` at
 *   most: the one read the longest ago is closed for a new one.
 *
 * Every instance reads in full what moved since its last read (`freshness.ts`), keeps the rest.
 * One merge request may be read again alone (`readRows`): its own six requests, and no list.
 * What a read tells is decided by my role on each merge request, never by the query that brought
 * it: someone else's tells nothing.
 */

export interface SyncedParams {
  readonly origin: string
  /** The sync queries, as text: another list is another instance, read first again. */
  readonly queries: ReadonlyArray<string>
}
export interface OpenedParams {
  readonly origin: string
  readonly project: string
  readonly iid: number
}

/** What my spaces follow, beside the sync queries. */
export interface Asked {
  /** Projects by their path: every open merge request of each. */
  readonly projects: ReadonlyArray<string>
  readonly mergeRequests: ReadonlyArray<MergeRequestReference>
}

export interface Sources {
  readonly synced: DataSourceHandle<SyncedParams>
  readonly opened: DataSourceHandle<OpenedParams>
  /** My username, once a read said it. */
  readonly me: SubscriptionRef.SubscriptionRef<string | null>
  /** The sync queries GitLab gave fewer of than it holds, as the last read said. */
  readonly cut: SubscriptionRef.SubscriptionRef<ReadonlyArray<SyncCut>>
  /**
   * Keeps the merge request `reference` read while its page is: opens its instance of `opened`
   * unless the sync holds it. Called once it was read, never for a reference to nothing; past
   * `OPENED_MAX`, the one whose page was read the longest ago is closed.
   */
  readonly follow: (reference: string, project: string, iid: number) => Effect.Effect<void>
  /** What `synced` holds too from now on; read again when it asks for more. */
  readonly ask: (asked: Asked) => Effect.Effect<void>
  /** Reads every open instance again now, as asked. */
  readonly refresh: Effect.Effect<void>
}

/** How long a merge request opened by its reference stays read once its page is no longer read. */
const OPENED_FOR = Duration.days(1)

/** How many merge requests opened by their reference are read at most. */
export const OPENED_MAX = 50

const instanceOf = (source: string, key: string) => `${source}:${key}`

export const makeSources = (input: {
  readonly reader: Reader
  readonly connection: Connection<GitLabConnection>
}): Effect.Effect<Sources, never, Store | Journal | Notifications | PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    const { reader, connection } = input
    const store = yield* Store
    const journal = yield* Journal
    const notifications = yield* Notifications
    const services = yield* Effect.context<PluginSettings>()
    const scope = yield* Effect.scope

    // Who I am, as the rows say until a read says it again.
    const held = yield* store.rows({ kind: "merge_request" })
    const known = held.map(mergeRequestRowOf).find((row) => row !== null)
    const me = yield* SubscriptionRef.make<string | null>(known?.me ?? null)
    const cut = yield* SubscriptionRef.make<ReadonlyArray<SyncCut>>([])
    /** When each instance last read in full. */
    const lastFullAt = new Map<string, number>()
    /**
     * The merge requests the queries' lists gave that no query keeps once read, by id: what their
     * lists said then. One whose summary has not moved and whose pipeline ended is not read again
     * until the next full read, as a kept row is not (`canKeep`).
     */
    const outside = new Map<string, KeptRead>()
    /** The instances whose next write tells nothing: they were read by another account. */
    const silent = new Set<string>()
    let asked: Asked = { projects: [], mergeRequests: [] }
    /** The merge requests opened by their reference, with when their page was last read. */
    const opened = new Map<string, { project: string; iid: number; at: number }>()

    const failed = (error: RemoteError | RemoteFailed): SourceFailed =>
      error._tag === "RemoteError"
        ? connection.sourceFailedOf(error)
        : new SourceFailed({ message: error.message, transport: false })

    /** The rows an instance holds, decoded, by id. */
    const knownOf = (context: ReadContext) =>
      context.known("merge_request").pipe(
        Effect.map((rows) => {
          const byId = new Map<string, MergeRequestRow>()
          for (const row of rows) {
            const decoded = mergeRequestRowOf(row)
            if (decoded !== null) byId.set(String(row.id), decoded)
          }
          return byId
        }),
      )

    /**
     * The merge requests `rows` names, as the instance holds them; `null` when it takes a whole
     * read to say: another kind of row, one that no longer decodes, or rows another account read.
     */
    const askedOf = (rows: ReadonlyArray<RowRef>, context: ReadContext, username: string) =>
      Effect.map(knownOf(context), (byId) => {
        const found = rows.flatMap(({ kind, id }) => {
          const row = kind === "merge_request" ? byId.get(String(id)) : undefined
          return row === undefined || row.me !== username ? [] : [{ id: String(id), row }]
        })
        return found.length === rows.length ? found : null
      })

    /** Who I am: read again on a full read or while unknown. */
    const whoAmI = (gitlab: GitLabConnection, full: boolean) =>
      Effect.gen(function* () {
        const now = yield* SubscriptionRef.get(me)
        if (now !== null && !full) return now
        const user = yield* reader.user(gitlab)
        yield* SubscriptionRef.set(me, user.username)
        return user.username
      })

    /** What `synced` holds now: the queries that parse, and what my spaces follow. */
    const heldBy = (params: SyncedParams, username: string) => {
      const following = asked
      // A query that no longer parses brings none: the settings refuse to save one.
      const queries = [
        ...params.queries,
        ...following.projects.map((project) => `project:${project}`),
      ].flatMap((query) => {
        const parsed = parseFilter(query)
        return parsed._tag === "Error"
          ? []
          : [{ query, filter: parsed.filter, scope: listScopeOf(parsed.filter, username) }]
      })
      const named = new Set(following.mergeRequests.map(referenceOf))
      return {
        queries,
        mergeRequests: following.mergeRequests,
        /** Whether a merge request, once read, is one of those. */
        keeps: (mr: MergeRequest, settings: Parameters<typeof stagesOf>[1]) =>
          named.has(referenceOf(mr)) ||
          queries.some(({ filter }) =>
            filterMatches(filter, subjectOf(mr, stagesOf(mr, settings)), username),
          ),
      }
    }

    /**
     * A read of the synced merge requests: those the queries' lists give, each read in full
     * unless it can keep its last read, kept when one of the queries keeps it; a batch of all of
     * them.
     */
    const readSynced = (params: SyncedParams, context: ReadContext) =>
      Effect.gen(function* () {
        const gitlab = yield* connection.current
        const settings = yield* readSettings
        const instance = instanceOf("synced", context.key)
        const now = yield* Clock.currentTimeMillis
        const full = isFullRead({
          asked: context.asked || context.first,
          lastFullAt: lastFullAt.get(instance) ?? null,
          now,
        })
        const username = yield* whoAmI(gitlab, full)
        const rows = yield* knownOf(context)
        if ([...rows.values()].some((row) => row.me !== username)) silent.add(instance)
        const holding = heldBy(params, username)
        const listed = yield* reader.synced(gitlab, holding.queries, holding.mergeRequests)
        yield* SubscriptionRef.set(cut, listed.cut)
        const summaries = new Map(listed.items.map((item) => [String(item.id), summaryOf(item)]))
        if (full) outside.clear()
        const items = listed.items.filter((item) => {
          const id = String(item.id)
          const left = outside.get(id)
          return left === undefined || !canKeep({ kept: left, summary: summaries.get(id) ?? "" })
        })
        const reads = yield* reader.readAll({
          connection: gitlab,
          items,
          me: username,
          serviceAccounts: settings.serviceAccounts,
          kept: (item) => {
            const row = rows.get(String(item.id))
            return (
              !full &&
              row !== undefined &&
              row.me === username &&
              canKeep({
                kept: { summary: row.summary, pipeline: row.mergeRequest.pipeline },
                summary: summaries.get(String(item.id)) ?? "",
              })
            )
          },
        })
        const entries = reads.flatMap((read) => {
          if (isKept(read)) return []
          const id = read.mergeRequest.id
          if (holding.keeps(read.mergeRequest, settings)) {
            outside.delete(id)
            return [entryOf(read, summaries)]
          }
          outside.set(id, {
            summary: summaries.get(id) ?? "",
            pipeline: read.mergeRequest.pipeline,
          })
          return []
        })
        // What no list gives any more is forgotten: it is read again should one give it.
        for (const id of [...outside.keys()]) if (!summaries.has(id)) outside.delete(id)
        if (full) lastFullAt.set(instance, now)
        return batchOf({
          reads: entries,
          kept: reads.flatMap((read) => (isKept(read) ? [read.kept] : [])),
          known: rows,
          me: username,
        })
      }).pipe(Effect.provideContext(services), Effect.mapError(failed))

    /**
     * Some synced merge requests read again, each in full and with no list: one that is no longer
     * open, or that no query keeps any more, leaves as a read of the lists would have it leave.
     */
    const readSyncedRows = (
      params: SyncedParams,
      rows: ReadonlyArray<RowRef>,
      context: ReadContext,
    ) =>
      Effect.gen(function* () {
        const gitlab = yield* connection.current
        const settings = yield* readSettings
        const username = yield* whoAmI(gitlab, false)
        const found = yield* askedOf(rows, context, username)
        if (found === null) return null
        const holding = heldBy(params, username)
        const reads = yield* Effect.forEach(
          found,
          ({ id, row }) =>
            reader
              .readFull({
                connection: gitlab,
                project: row.project,
                iid: row.iid,
                me: username,
                serviceAccounts: settings.serviceAccounts,
              })
              .pipe(
                Effect.catchIf(
                  (error) => error.reason === "missing",
                  () => Effect.succeed(null),
                ),
                Effect.map((read) => ({ id, row, read })),
              ),
          { concurrency: 2 },
        )
        const entries: Array<ReadEntry> = []
        const gone: Array<string> = []
        for (const { id, row, read } of reads) {
          const open = read?.mergeRequest.state === "opened"
          if (read !== null && open && holding.keeps(read.mergeRequest, settings)) {
            // The lists' summary stays the row's: this read does not know it.
            entries.push({ ...read, summary: row.summary })
            continue
          }
          gone.push(id)
          if (read !== null && open) {
            outside.set(id, { summary: row.summary, pipeline: read.mergeRequest.pipeline })
          }
        }
        return rowsBatchOf({ reads: entries, gone, me: username })
      }).pipe(Effect.provideContext(services), Effect.mapError(failed))

    const synced = yield* store.source<SyncedParams>("synced", {
      read: readSynced,
      readRows: readSyncedRows,
      applied: (applied) =>
        told(applied, { added: true, gone: true }).pipe(Effect.andThen(closeListed)),
    })

    /** The merge request `params` names, in full; `null` when it is gone, or out of the token's reach. */
    const readOpened = (
      gitlab: GitLabConnection,
      params: OpenedParams,
      username: string,
      serviceAccounts: ReadonlyArray<string>,
    ) =>
      reader
        .readFull({
          connection: gitlab,
          project: params.project,
          iid: params.iid,
          me: username,
          serviceAccounts,
        })
        .pipe(
          Effect.catchIf(
            (error) => error.reason === "missing" || error.reason === "forbidden",
            () => Effect.succeed(null),
          ),
        )

    const openedSource = yield* store.source<OpenedParams>("opened", {
      read: (params, context) =>
        Effect.gen(function* () {
          const gitlab = yield* connection.current
          const settings = yield* readSettings
          const username = yield* whoAmI(gitlab, context.asked || context.first)
          const rows = yield* knownOf(context)
          if ([...rows.values()].some((row) => row.me !== username)) {
            silent.add(instanceOf("opened", context.key))
          }
          const read = yield* readOpened(gitlab, params, username, settings.serviceAccounts)
          // The lists' summary, as the row holds it: this read does not know it, and the row's
          // next list read must not find it moved.
          const stored =
            read === null ? null : yield* store.get("merge_request", read.mergeRequest.id)
          const summary =
            stored === null || Option.isNone(stored)
              ? ""
              : (mergeRequestRowOf(stored.value)?.summary ?? "")
          return batchOf({
            reads: read === null ? [] : [{ ...read, summary }],
            kept: [],
            known: rows,
            me: username,
          })
        }).pipe(Effect.provideContext(services), Effect.mapError(failed)),
      // The one merge request it holds: the same read, without asking who I am again.
      readRows: (params, rows, context) =>
        Effect.gen(function* () {
          const gitlab = yield* connection.current
          const settings = yield* readSettings
          const username = yield* whoAmI(gitlab, false)
          const [only, ...others] = (yield* askedOf(rows, context, username)) ?? []
          if (only === undefined || others.length > 0) return null
          const read = yield* readOpened(gitlab, params, username, settings.serviceAccounts)
          // The reference may name another merge request by now: a whole read holds that one.
          if (read !== null && read.mergeRequest.id !== only.id) return null
          return rowsBatchOf({
            reads: read === null ? [] : [{ ...read, summary: only.row.summary }],
            gone: read === null ? [only.id] : [],
            me: username,
          })
        }).pipe(Effect.provideContext(services), Effect.mapError(failed)),
      applied: (applied) => told(applied, { added: false, gone: false }),
    })

    // ——— What a read tells ———

    const titleOf = (
      change: Change & { readonly name: Exclude<Change["name"], "pipelineFinished"> },
    ) => {
      const reference = change.reference
      const countOf = (field: string) => {
        const value = change.state[field]
        return typeof value === "number" ? value : 1
      }
      switch (change.name) {
        case "newThreads":
          return GitLabMessages.text("notice.newThreads.title", {
            reference,
            count: countOf("count"),
          })
        case "threadReplied":
          return GitLabMessages.text("notice.threadReplied.title", {
            reference,
            count: countOf("count"),
            threads: countOf("threads"),
          })
        case "commitsPushed":
          return typeof change.state.commits === "number"
            ? GitLabMessages.text("notice.commitsPushed.titleCount", {
                reference,
                count: change.state.commits,
              })
            : GitLabMessages.text("notice.commitsPushed.title", { reference })
        default:
          return GitLabMessages.text(`notice.${change.name}.title`, { reference })
      }
    }

    /**
     * Records the change, and tells it unless it was recorded already: two instances that see the
     * same occurrence give it the same key (`occurrenceOf`), and the person is told once. A change
     * of Daive's own doing (`mine`: a review it posted) is recorded only, which the core marks as
     * Daive's own: no notice, and no rule fires on it.
     */
    const tell = (change: Change, occurrence: string, mine: boolean) =>
      Effect.gen(function* () {
        const event = GitLabPlugin.events.merge_request.byName(change.name)
        const recorded = yield* journal.append(event, {
          id: change.id,
          data: change.state,
          key: `${change.id}:${change.name}:${occurrence}`,
        })
        // `pipelineFinished`, the one event with no notice of its own, is recorded only.
        const name = change.name
        if (!recorded || mine || name === "pipelineFinished") return
        yield* notifications
          .notify(event, {
            title: titleOf({ ...change, name }),
            href: mergeRequestRouteOf(change.reference),
            key: `${change.id}:${change.name}`,
            id: change.id,
          })
          .pipe(
            Effect.catch((refused) =>
              Effect.logWarning("gitlab: a notification was refused", refused.message),
            ),
          )
      })

    const itemOfRow = (row: MergeRequestRow, settings: { readonly readyLabel: string }) =>
      baselineItemOf(row.mergeRequest, settings, row.facts.sha)

    /** What became of a merge request that left a list: asked of GitLab. */
    const departureOf = (row: MergeRequestRow): Effect.Effect<Departure> =>
      Effect.gen(function* () {
        const gitlab = yield* connection.optional
        if (gitlab === null) return "unknown"
        return yield* reader
          .stateOf(gitlab, row.mergeRequest.project, row.mergeRequest.iid)
          .pipe(Effect.orElseSucceed(() => "unknown" as const))
      })

    /**
     * Tells what a write changed: the changes of rows that stayed, those that were merged or
     * closed, and for `synced` the new ones (to review) and those that left it. What is told
     * follows my role on each merge request (`changesBetween`): someone else's that a query
     * brings tells nothing. Never for a first read, nor for one by another account than the rows';
     * what Daive changed itself is recorded and told to nobody.
     */
    const told = (
      applied: Applied<unknown>,
      options: { readonly added: boolean; readonly gone: boolean },
    ): Effect.Effect<void> =>
      Effect.gen(function* () {
        const instance = instanceOf(applied.source, applied.key)
        const quiet = silent.delete(instance)
        const changes = applied.kinds.merge_request
        if (applied.first || quiet || changes === undefined) return
        const settings = yield* readSettings
        const before: Record<string, BaselineItem> = {}
        const after: Record<string, BaselineItem> = {}
        const departures: Record<string, Departure> = {}
        /** By id: the row a change is told from (after, or the last open one for a departure). */
        const found: Record<string, Row> = {}
        /** By id: what its discussions said that is new, for those that stayed. */
        const activity: Record<string, Activity> = {}
        const discussions = discussionsByOwner(applied.kinds.discussion)
        const rowOf = (row: Row) => mergeRequestRowOf(row)
        for (const pair of changes.changed) {
          const was = rowOf(pair.before)
          const now = rowOf(pair.after)
          if (was === null || now === null || was.me !== now.me) continue
          const id = String(pair.after.id)
          before[id] = itemOfRow(was, settings)
          if (now.mergeRequest.state === "opened") {
            after[id] = itemOfRow(now, settings)
            found[id] = pair.after
            activity[id] = activityOf({
              changed: discussions.changed.get(id) ?? [],
              added: discussions.added.get(id) ?? [],
              me: now.me,
              serviceAccounts: settings.serviceAccounts,
            })
          } else if (was.mergeRequest.state === "opened") {
            departures[id] = now.mergeRequest.state
            found[id] = pair.before
          }
        }
        if (options.added) {
          for (const row of changes.added) {
            const now = rowOf(row)
            if (now !== null && now.mergeRequest.state === "opened") {
              after[String(row.id)] = itemOfRow(now, settings)
              found[String(row.id)] = row
            }
          }
        }
        if (options.gone) {
          for (const { row } of changes.gone) {
            const was = rowOf(row)
            // A row another instance wrote as merged or closed: that instance told it.
            if (
              was === null ||
              was.mergeRequest.role === "other" ||
              was.mergeRequest.state !== "opened"
            ) {
              continue
            }
            const id = String(row.id)
            before[id] = itemOfRow(was, settings)
            departures[id] = yield* departureOf(was)
            found[id] = row
          }
        }
        const news = changesBetween(before as Baseline, after as Baseline, departures, activity)
        yield* Effect.forEach(
          news,
          (change) => {
            const row = found[change.id]
            return row === undefined
              ? Effect.void
              : tell(change, occurrenceOf(change, row), applied.mine("merge_request", change.id))
          },
          { discard: true },
        )
      }).pipe(Effect.provideContext(services))

    // ——— The instances ———

    const lock = yield* Semaphore.make(1)

    /** Opens what the settings say, closes the rest. */
    const sync = Effect.gen(function* () {
      const gitlab = yield* connection.optional
      const settings = yield* readSettings
      if (gitlab === null) {
        yield* synced.close(SYNCED_KEY)
        yield* Effect.forEach(opened.keys(), (key) => openedSource.close(key), { discard: true })
        return
      }
      const origin = originOf(gitlab.url)
      const options = { everyMs: settings.pollEverySeconds * 1000 }
      yield* synced.open(SYNCED_KEY, { origin, queries: settings.syncQueries }, options)
      for (const [key, { project, iid }] of opened) {
        yield* openedSource.open(key, { origin, project, iid }, options)
      }
    }).pipe(Effect.provideContext(services), lock.withPermits(1))

    const refresh = Effect.all([synced.refresh(), openedSource.refresh()], {
      concurrency: "unbounded",
      discard: true,
    })

    yield* sync
    // A setting or the token changed: open what they say now, and read again.
    yield* connection.changes.pipe(
      Stream.runForEach(() => sync.pipe(Effect.andThen(Effect.forkScoped(refresh)))),
      Effect.forkScoped,
    )

    // Closes the merge requests opened by their reference whose page was not read for a day.
    yield* Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      for (const [key, { at }] of opened) {
        if (now - at >= Duration.toMillis(OPENED_FOR)) {
          opened.delete(key)
          yield* openedSource.close(key)
        }
      }
    }).pipe(Effect.repeat(Schedule.spaced(Duration.hours(1))), Effect.forkScoped)

    /**
     * Closes the merge requests opened by their reference that the sync now holds: it reads them
     * from now on. Each is read once more first, apart from the sync's telling: the sync that just
     * found the row joined it as it was, and this last read writes and tells what changed.
     */
    const closeListed: Effect.Effect<void> = Effect.gen(function* () {
      for (const key of [...opened.keys()]) {
        if (!(yield* isListed(key))) continue
        opened.delete(key)
        yield* Effect.forkIn(
          openedSource.refresh(key).pipe(Effect.andThen(openedSource.close(key))),
          scope,
        )
      }
    })

    const isListed = (reference: string) =>
      store
        .count({
          kind: "merge_request",
          source: { name: "synced", key: SYNCED_KEY },
          where: { reference },
        })
        .pipe(Effect.map((count) => count > 0))

    const follow: Sources["follow"] = (reference, project, iid) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const held = opened.get(reference)
        if (held !== undefined) {
          opened.set(reference, { ...held, at: now })
          return
        }
        if (yield* isListed(reference)) return
        const gitlab = yield* connection.optional
        if (gitlab === null) return
        const settings = yield* readSettings.pipe(Effect.provideContext(services))
        // Room for one more: the one whose page was read the longest ago goes.
        while (opened.size >= OPENED_MAX) {
          const oldest = [...opened].reduce((a, b) => (b[1].at < a[1].at ? b : a))[0]
          opened.delete(oldest)
          yield* openedSource.close(oldest)
        }
        opened.set(reference, { project, iid, at: now })
        yield* openedSource.open(
          reference,
          { origin: originOf(gitlab.url), project, iid },
          { everyMs: settings.pollEverySeconds * 1000 },
        )
      })

    const ask: Sources["ask"] = (next) =>
      Effect.gen(function* () {
        const before = new Set([...asked.projects, ...asked.mergeRequests.map(referenceOf)])
        const more = [...next.projects, ...next.mergeRequests.map(referenceOf)].some(
          (one) => !before.has(one),
        )
        asked = next
        // What a query left out before is asked for now.
        outside.clear()
        // Less asked for: what goes leaves at the next read.
        if (more) yield* Effect.forkIn(synced.refresh(), scope)
      })

    return { synced, opened: openedSource, me, cut, follow, ask, refresh }
  })

const isKept = (read: FullRead | Kept): read is Kept => "kept" in read

/**
 * What names one occurrence of a change, so that two instances that see it give it the same key
 * and another occurrence of the same change gets another one. `row` is the row it was told from.
 *
 * - To review: the merge request's `updatedAt`, which a review request moves. An instance that
 *   finds the row new to it tells it from the row as the store holds it, so it says what the
 *   instance that wrote the row said.
 * - Merged or closed: the `updatedAt` of the row while it was still open, which a reopening moves.
 * - A reply, or commits pushed: what the change says of itself (`Change.occurrence`), the newest
 *   reply's id or the head before and after, which every instance reads alike.
 * - The rest is told by the one read that wrote the change (the others find the row as it is):
 *   that write, by when it was made, besides `updatedAt`.
 */
export const occurrenceOf = (change: Change, row: Row): string => {
  if (change.occurrence !== undefined) return change.occurrence
  const updatedAt = typeof row.data.updatedAt === "string" ? row.data.updatedAt : ""
  switch (change.name) {
    case "toReview":
    case "merged":
    case "closed":
      return updatedAt
    default:
      return `${updatedAt}:${row.fetchedAt}`
  }
}

/**
 * The discussions a write changed, by the merge request that owns them (its owner field): those
 * held before and different now, and those new to it. One that no longer decodes is left out.
 */
const discussionsByOwner = (changes: KindChanges | undefined) => {
  const changed = new Map<string, Array<{ before: Discussion; after: Discussion }>>()
  const added = new Map<string, Array<Discussion>>()
  const ownerOf = (row: Row) => {
    const owner = row.data.mergeRequest
    return typeof owner === "string" || typeof owner === "number" ? String(owner) : null
  }
  for (const pair of changes?.changed ?? []) {
    const owner = ownerOf(pair.after)
    const before = discussionOf(pair.before)
    const after = discussionOf(pair.after)
    if (owner === null || before === null || after === null) continue
    changed.set(owner, [...(changed.get(owner) ?? []), { before, after }])
  }
  for (const row of changes?.added ?? []) {
    const owner = ownerOf(row)
    const discussion = discussionOf(row)
    if (owner === null || discussion === null) continue
    added.set(owner, [...(added.get(owner) ?? []), discussion])
  }
  return { changed, added }
}

const entryOf = (read: FullRead, summaries: ReadonlyMap<string, string>): ReadEntry => ({
  ...read,
  summary: summaries.get(read.mergeRequest.id) ?? "",
})
