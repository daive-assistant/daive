import { entityRefOf, NewNotification, type RemoteFailed } from "@daive/sdk/contracts"
import {
  type Applied,
  type Connection,
  type DataSourceHandle,
  Journal,
  Notifications,
  type PluginSettings,
  type ReadContext,
  type RemoteError,
  type Row,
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
import { type EventName, eventNameOf } from "../../shared/events.ts"
import { listScopeOf, parseFilter } from "../../shared/filter.ts"
import { PLUGIN_ID } from "../../shared/model.ts"
import { mergeRequestRouteOf, originOf } from "../../shared/reference.ts"
import type { Connection as GitLabConnection } from "../adapters/rest.ts"
import {
  type Baseline,
  type BaselineItem,
  baselineItemOf,
  type Change,
  changesBetween,
  type Departure,
} from "../domain/baseline.ts"
import { canKeep, isFullRead, summaryOf } from "../domain/freshness.ts"
import type { RestMergeRequest } from "../domain/rest.ts"
import { batchOf, type MergeRequestRow, mergeRequestRowOf, type ReadEntry } from "../domain/rows.ts"
import { MINE_KEY } from "../store.ts"
import type { FullRead, Kept, Reader } from "./reader.ts"
import { readSettings } from "./settings.ts"
import type { Views } from "./views.ts"

/**
 * The plugin's data sources and their instances: what of GitLab the store reads, and what a read
 * that changed something tells (an event in the journal, a notification).
 *
 * - `mine` (`MINE_KEY`): my open merge requests and those I review.
 * - `view`, by view id: the open merge requests GitLab gives for the filter of a view I made.
 * - `opened`, by reference: a merge request whose page I read and that no list holds; closed once
 *   a list holds it, or once its page has not been read for a day. `OPENED_MAX` at most: the one
 *   read the longest ago is closed for a new one.
 *
 * Every instance reads in full what moved since its last read (`freshness.ts`), keeps the rest.
 */

export interface MineParams {
  readonly origin: string
}
export interface ViewParams {
  readonly origin: string
  /** The view's filter as text. */
  readonly filter: string
}
export interface OpenedParams {
  readonly origin: string
  readonly project: string
  readonly iid: number
}

/** What GitLab says the lists hold when it gave fewer: by fixed view id or view id. */
export type Totals = Readonly<Record<string, number | null>>

export interface Sources {
  readonly mine: DataSourceHandle<MineParams>
  readonly view: DataSourceHandle<ViewParams>
  readonly opened: DataSourceHandle<OpenedParams>
  /** My username, once a read said it. */
  readonly me: SubscriptionRef.SubscriptionRef<string | null>
  readonly totals: SubscriptionRef.SubscriptionRef<Totals>
  /**
   * Keeps the merge request `reference` read while its page is: opens its instance of `opened`
   * unless a list holds it. Called once it was read, never for a reference to nothing; past
   * `OPENED_MAX`, the one whose page was read the longest ago is closed.
   */
  readonly follow: (reference: string, project: string, iid: number) => Effect.Effect<void>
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
  readonly views: Views
}): Effect.Effect<Sources, never, Store | Journal | Notifications | PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    const { reader, connection, views } = input
    const store = yield* Store
    const journal = yield* Journal
    const notifications = yield* Notifications
    const services = yield* Effect.context<PluginSettings>()
    const scope = yield* Effect.scope

    // Who I am, as the rows say until a read says it again.
    const held = yield* store.rows({ kind: "merge_request" })
    const known = held.map(mergeRequestRowOf).find((row) => row !== null)
    const me = yield* SubscriptionRef.make<string | null>(known?.me ?? null)
    const totals = yield* SubscriptionRef.make<Totals>({})
    /** When each instance last read in full. */
    const lastFullAt = new Map<string, number>()
    /** The instances whose next write tells nothing: they were read by another account. */
    const silent = new Set<string>()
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

    /** Who I am: read again on a full read or while unknown. */
    const whoAmI = (gitlab: GitLabConnection, full: boolean) =>
      Effect.gen(function* () {
        const now = yield* SubscriptionRef.get(me)
        if (now !== null && !full) return now
        const user = yield* reader.user(gitlab)
        yield* SubscriptionRef.set(me, user.username)
        return user.username
      })

    /**
     * A read of listed merge requests: those the lists give, each read in full unless it can keep
     * its last read; a batch of all of them.
     */
    const readListed = (
      source: string,
      context: ReadContext,
      list: (
        gitlab: GitLabConnection,
        username: string,
      ) => Effect.Effect<ReadonlyArray<RestMergeRequest>, RemoteError>,
    ) =>
      Effect.gen(function* () {
        const gitlab = yield* connection.current
        const settings = yield* readSettings
        const instance = instanceOf(source, context.key)
        const now = yield* Clock.currentTimeMillis
        const full = isFullRead({
          asked: context.asked || context.first,
          lastFullAt: lastFullAt.get(instance) ?? null,
          now,
        })
        const username = yield* whoAmI(gitlab, full)
        const rows = yield* knownOf(context)
        if ([...rows.values()].some((row) => row.me !== username)) silent.add(instance)
        const items = yield* list(gitlab, username)
        const summaries = new Map(items.map((item) => [String(item.id), summaryOf(item)]))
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
        if (full) lastFullAt.set(instance, now)
        return batchOf({
          reads: reads.flatMap((read) => (isKept(read) ? [] : [entryOf(read, summaries)])),
          kept: reads.flatMap((read) => (isKept(read) ? [read.kept] : [])),
          known: rows,
          me: username,
        })
      }).pipe(Effect.provideContext(services), Effect.mapError(failed))

    const mine = yield* store.source<MineParams>("mine", {
      read: (_params, context) =>
        readListed("mine", context, (gitlab, username) =>
          reader.lists(gitlab, username).pipe(
            Effect.tap(({ totals: said }) =>
              SubscriptionRef.update(totals, (all) => ({ ...all, ...said })),
            ),
            Effect.map(({ items }) => items),
          ),
        ),
      applied: (applied) =>
        told(applied, { added: true, gone: true }).pipe(Effect.andThen(closeListed)),
    })

    const view = yield* store.source<ViewParams>("view", {
      read: (params, context) =>
        readListed("view", context, (gitlab, username) => {
          const parsed = parseFilter(params.filter)
          // A filter that no longer reads gives none: the view says so where it is edited.
          if (parsed._tag === "Error") return Effect.succeed([])
          return reader.viewList(gitlab, listScopeOf(parsed.filter, username)).pipe(
            Effect.tap((page) =>
              SubscriptionRef.update(totals, (all) => ({
                ...all,
                [context.key]: page.truncated ? page.total : null,
              })),
            ),
            Effect.map((page) => page.items),
          )
        }),
      applied: (applied) =>
        told(applied, { added: false, gone: false }).pipe(Effect.andThen(closeListed)),
    })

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
          const read = yield* reader
            .readFull({
              connection: gitlab,
              project: params.project,
              iid: params.iid,
              me: username,
              serviceAccounts: settings.serviceAccounts,
            })
            .pipe(
              // Gone, or out of the token's reach: the instance holds nothing.
              Effect.catchIf(
                (error) => error.reason === "missing" || error.reason === "forbidden",
                () => Effect.succeed(null),
              ),
            )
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
      applied: (applied) => told(applied, { added: false, gone: false }),
    })

    // ——— What a read tells ———

    const titleOf = (change: Change) => {
      const reference = change.reference
      switch (change.name) {
        case "newThreads":
          return GitLabMessages.text("notice.newThreads.title", {
            reference,
            count: typeof change.state.count === "number" ? change.state.count : 1,
          })
        default:
          return GitLabMessages.text(`notice.${change.name}.title`, { reference })
      }
    }

    /**
     * Records the change, and tells it unless it was recorded already: two instances that see the
     * same occurrence give it the same key (`occurrenceOf`), and the person is told once.
     */
    const tell = (change: Change, occurrence: string) =>
      Effect.gen(function* () {
        const entity = entityRefOf(PLUGIN_ID, "merge_request", change.id)
        const recorded = yield* journal.append({
          name: eventNameOf(change.name),
          entity,
          data: change.state,
          key: `${change.id}:${change.name}:${occurrence}`,
        })
        if (!recorded) return
        yield* notifications
          .notify(
            new NewNotification({
              kind: change.name satisfies EventName,
              title: titleOf(change),
              href: mergeRequestRouteOf(change.reference),
              key: `${change.id}:${change.name}`,
              entity,
            }),
          )
          .pipe(
            Effect.catch((refused) =>
              Effect.logWarning("gitlab: a notification was refused", refused.message),
            ),
          )
      })

    const itemOfRow = (row: MergeRequestRow, settings: { readonly readyLabel: string }) =>
      baselineItemOf(row.mergeRequest, settings)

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
     * closed, and for `mine` the new ones (to review) and those that left the lists. Never for a
     * first read, nor for one by another account than the rows'.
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
        const news = changesBetween(before as Baseline, after as Baseline, departures)
        yield* Effect.forEach(
          news,
          (change) => {
            const row = found[change.id]
            return row === undefined ? Effect.void : tell(change, occurrenceOf(change, row))
          },
          { discard: true },
        )
      }).pipe(Effect.provideContext(services))

    // ——— The instances ———

    /** The views whose instance is open, by id. */
    const openViews = new Set<string>()
    const lock = yield* Semaphore.make(1)

    /** Opens what the settings and my views say, closes the rest. */
    const sync = Effect.gen(function* () {
      const gitlab = yield* connection.optional
      const settings = yield* readSettings
      if (gitlab === null) {
        yield* mine.close(MINE_KEY)
        yield* Effect.forEach(openViews, (id) => view.close(id), { discard: true })
        openViews.clear()
        yield* Effect.forEach(opened.keys(), (key) => openedSource.close(key), { discard: true })
        return
      }
      const origin = originOf(gitlab.url)
      const options = { everyMs: settings.pollEverySeconds * 1000 }
      yield* mine.open(MINE_KEY, { origin }, options)
      const made = views.current()
      const ids = new Set(made.map((one) => one.made.id))
      for (const id of openViews) {
        if (!ids.has(id)) {
          yield* view.close(id)
          openViews.delete(id)
        }
      }
      for (const one of made) {
        yield* view.open(one.made.id, { origin, filter: one.made.filter }, options)
        openViews.add(one.made.id)
      }
      for (const [key, { project, iid }] of opened) {
        yield* openedSource.open(key, { origin, project, iid }, options)
      }
    }).pipe(Effect.provideContext(services), lock.withPermits(1))

    const refresh = Effect.all([mine.refresh(), view.refresh(), openedSource.refresh()], {
      concurrency: "unbounded",
      discard: true,
    })

    yield* sync
    // A setting or the token changed: open what they say now, and read again.
    yield* connection.changes.pipe(
      Stream.runForEach(() => sync.pipe(Effect.andThen(Effect.forkScoped(refresh)))),
      Effect.forkScoped,
    )
    yield* views.changes.pipe(
      Stream.drop(1),
      Stream.runForEach(() => sync),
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
     * Closes the merge requests opened by their reference that a list now holds: the list reads
     * them from now on. Each is read once more first, apart from the list's telling: a list that
     * just found the row joined it as it was, and this last read writes and tells what changed.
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
      Effect.gen(function* () {
        const sources = [
          { name: "mine", key: MINE_KEY },
          ...[...openViews].map((key) => ({ name: "view", key })),
        ]
        for (const source of sources) {
          const count = yield* store.count({
            kind: "merge_request",
            source,
            where: { reference },
          })
          if (count > 0) return true
        }
        return false
      })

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

    return { mine, view, opened: openedSource, me, totals, follow, refresh }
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
 * - The rest is told by the one read that wrote the change (the others find the row as it is):
 *   that write, by when it was made, besides `updatedAt`.
 */
export const occurrenceOf = (change: Change, row: Row): string => {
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

const entryOf = (read: FullRead, summaries: ReadonlyMap<string, string>): ReadEntry => ({
  ...read,
  summary: summaries.get(read.mergeRequest.id) ?? "",
})
