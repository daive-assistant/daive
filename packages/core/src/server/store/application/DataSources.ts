import {
  type DataSourceStatus,
  dataSourceId,
  PlatformMessages,
  type Presence,
  Refused,
  StoreMessages,
  type Text,
} from "@daive/sdk/contracts"
import type {
  Batch,
  BatchRow,
  DataSourceHandle,
  DataSourceReader,
  ReadContext,
  RowRef,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import {
  Cause,
  Clock,
  Context,
  Deferred,
  Effect,
  Exit,
  Layer,
  Option,
  Queue,
  Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { Redactor } from "../../platform/index.ts"
import {
  afterFailure,
  afterSuccess,
  type Cadence,
  type Intervals,
  intervalsOf,
  nextReadAfterLimit,
  nextReadAt,
  type PagePresence,
  PRESENCE_TTL_MS,
  paceOf,
  rebuildDueAt,
} from "../domain/cadence.ts"
import { CHANNEL_EVERY_MS } from "../domain/channel.ts"
import {
  clearableBy,
  isMarked,
  type Mark,
  type Marks,
  markKeyOf,
  NO_MARKS,
  withoutMarks,
  writeBegun,
  writeEnded,
} from "../domain/ownWrites.ts"
import { distinctRows, gathered, ROWS_MAX, type Rung, ringDueAt, rungOf } from "../domain/ring.ts"
import { type RowId, scrubbedText, stableJson } from "../domain/rows.ts"
import { AppliedOwnWrites } from "./OwnWrites.ts"
import { Stores, type Written } from "./Stores.ts"

/**
 * How long an instance an earlier run left may wait for its plugin to open it again, once its
 * source has its reader: past that, it is closed, and the rows it alone held go.
 */
export const UNOPENED_GRACE_MS = 10 * 60_000

/** A read wanted now, not on the cadence. */
interface Wanted {
  /** Someone asked for it (`ReadContext.asked`), not the core. */
  readonly asked: boolean
  /** The rows wanted, and only them; `null` for the whole instance. */
  readonly rows: ReadonlyArray<RowRef> | null
  /** Told once that read ended. */
  readonly done: Deferred.Deferred<void> | null
}

/** An open instance, while this server runs. */
interface Instance {
  readonly key: string
  readonly params: unknown
  /** `params` as one text: what tells the same parameters from others. */
  readonly paramsJson: string
  intervals: Intervals
  cadence: Cadence
  /**
   * How long the service asked to wait at its last read (`Retry-After`): that read was a limit, not
   * a failure, and the next is due once it has passed. `null` after any other read.
   */
  limitedMs: number | null
  /**
   * When its last read started, among the steps of this server, when it succeeded; `null` when it
   * did not, or while there was none.
   */
  readStep: number | null
  /** Raised when its store is emptied: a read started before is not written. */
  epoch: number
  /** The reads wanted now: taken by the next read, which answers them when it ends. */
  wanted: ReadonlyArray<Wanted>
  /** What the signals of its service told it to read again, gathered; `null` for nothing. */
  rung: Rung | null
  /** When its last read of rows ended, `null` while there was none. */
  rowsAt: number | null
  /** Until when the service asked to wait at its last read of rows, `null` when it did not. */
  rowsLimitedUntil: number | null
  /** Rung when a read is wanted or the cadence changed: what an instance that waits hears. */
  readonly bell: Queue.Queue<void>
  /** Done when it is closed: nobody waits for a read of it any more. */
  readonly stopped: Deferred.Deferred<void>
  /** What its reads run in: closed with it, or with its source. */
  readonly scope: Scope.Closeable
}

/** A data source that has its reader. */
interface Registered {
  readonly owner: string
  readonly name: string
  readonly label: Text
  readonly reader: DataSourceReader<unknown>
  readonly scope: Scope.Scope
  readonly instances: Map<string, Instance>
  /** One opening or closing at a time. */
  readonly opening: Semaphore.Semaphore
  /** One write and its telling at a time, so that `applied` hears the writes in their order. */
  readonly telling: Semaphore.Semaphore
}

const sourceKey = (owner: string, name: string) => `${owner}\u0000${name}`

/** Why a read failed, as the status says it: the plugin's sentence, or Daive's own. */
const failureOf = (cause: Cause.Cause<SourceFailed | Refused>): Text =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => PlatformMessages.text("unexpected"),
    onSome: (failed) => failed.message,
  })

/** How long the service asked to wait, when a read failed because it limits the requests. */
const limitOf = (cause: Cause.Cause<SourceFailed | Refused>): number | null =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => null,
    onSome: (failed) =>
      failed._tag === "SourceFailed" && failed.retryAfterMs !== undefined
        ? failed.retryAfterMs
        : null,
  })

/** The rows a batch gives, those under another included, by `markKeyOf`. */
const givenBy = (batch: Batch): ReadonlySet<string> => {
  const given = new Set<string>()
  const add = (rows: Readonly<Record<string, ReadonlyArray<BatchRow>>>) => {
    for (const [kind, some] of Object.entries(rows)) {
      for (const row of some) {
        given.add(markKeyOf(kind, row.id))
        if ("children" in row && row.children !== undefined) add(row.children)
      }
    }
  }
  add(batch.rows)
  return given
}

/**
 * The reads of every plugin's data sources, on a cadence: an interval per instance and per pace,
 * hot while a page of Daive is shown, warm while pages are open but hidden, idle when none is
 * (`setPresence`), doubled after each failure in a row up to 30 min (`domain/cadence.ts`). An
 * instance waiting at a colder pace reads at once when the pace gets warmer and its read is due
 * by then.
 *
 * An instance is read at once when it is opened, then one read at a time. Between two of its reads
 * some of its rows may be read again alone, when its reader can (`readRows`): because someone asked
 * (`refreshRowOf`), or because its service said they moved (`ring`). That is no read of the
 * instance: its cadence, its status and its failures stay as they were.
 *
 * What a read gives is written by `Stores`, and the reader hears what it changed (`applied`) once
 * it is written: one write and its telling at a time for a source, never cut short once the write
 * is done. Where an instance stood (its last read, what it holds) is the store's, so a restart
 * goes on from there.
 *
 * While a channel speaks for a source (`spokenFor`), what its instances read since is kept fresh by
 * its signals: each is asked for every 10 min only (`CHANNEL_EVERY_MS`), and again at the pace of
 * now as soon as the channel falls. One that fails or is limited keeps its own spacing.
 *
 * A plugin's own writes to its service are marked (`DataSourceHandle.writing`): while a row is,
 * its reader hears it as its own (`Applied.mine`), and what records an event about it during
 * that `applied` reads so (`AppliedOwnWrites`). The marks are kept while this server runs.
 */
export class DataSources extends Context.Service<
  DataSources,
  {
    /**
     * Gives the source `name` of `owner` its reader, until the scope closes: its instances are
     * then no longer read, and what they hold stays. A source the plugin did not declare dies.
     */
    readonly source: <P>(
      owner: string,
      name: string,
      reader: DataSourceReader<P>,
    ) => Effect.Effect<DataSourceHandle<P>, never, Scope.Scope>
    /** Every open instance, by id, at once and then on every change. */
    readonly statuses: Stream.Stream<ReadonlyArray<DataSourceStatus>>
    /**
     * Reads the instance `id` now (`DataSourceStatus.id`), or every open instance without it;
     * answers once those reads ended, whatever they found. Refused when no instance has that id.
     */
    readonly refresh: (id?: string) => Effect.Effect<void, Refused>
    /**
     * Reads every open instance of the plugin `owner` now, or of its data source `source` alone,
     * as asked; answers once those reads ended. With none open, it is answered at once.
     */
    readonly refreshOf: (owner: string, source?: string) => Effect.Effect<void>
    /**
     * Reads the row `id` of `kind` of the plugin `owner` again, now, and answers once that ended.
     * Among the open instances that hold it (for an owned kind, through the row that owns it), the
     * first whose reader can reads that row alone, and the others see it as it is then; when none
     * can, each of them is read in whole, once. `false`, with nothing read, when no instance holds
     * the row. A kind `owner` did not declare dies: the caller checks it.
     */
    readonly refreshRowOf: (owner: string, kind: string, id: RowId) => Effect.Effect<boolean>
    /**
     * The service of the plugin `owner` says something of its data source `source` moved: what it
     * names is read again soon. No row: the whole instance; no key: every open instance. A row
     * several instances hold is read by one; one that none holds may be new, and has them read in
     * whole.
     *
     * Answered at once: the signals of a burst are gathered into one read, spaced out from the
     * last one (`domain/ring.ts`). A read under way is followed by one more, never two; a read of
     * rows that fails, by a whole one; while the service asks to wait, they wait for the same hour;
     * an instance that was never read or that fails reads in its own time, and what it was told is
     * left. A source that has no reader now, or an instance that is not open, is told nothing.
     */
    readonly ring: (
      owner: string,
      source: string,
      what?: { readonly key?: string; readonly rows?: ReadonlyArray<RowRef> },
    ) => Effect.Effect<void>
    /**
     * A channel of the plugin `owner` opened, that speaks for its data sources `sources`: every open
     * instance of them is read again in whole, a failing one included, since what the cut missed is
     * not said again. When it is `alone` to be told, they are asked for less often from their
     * next read on, until the scope closes.
     */
    readonly spokenFor: (
      owner: string,
      sources: ReadonlyArray<string>,
      alone: boolean,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * What the open page `page` says of itself: shown, hidden, or leaving (`away`). A page says
     * it again every minute: one not heard from for `PRESENCE_TTL_MS` is gone.
     */
    readonly setPresence: (page: string, presence: Presence) => Effect.Effect<void>
    /**
     * Empties the store of `owner` and has every open instance of it read again, each read its
     * first; answers once the store is empty, not once it is read. Refused when the plugin
     * declared no store.
     */
    readonly rebuild: (owner: string) => Effect.Effect<void, Refused>
    /**
     * The SDK's `Store` of the plugin `owner`: its own rows, sources and values, no other's. Its
     * channels are `Channels`'.
     */
    readonly facetOf: (owner: string) => Effect.Effect<Omit<Store["Service"], "channel">>
  }
>()("@daive/core/server/store/DataSources") {
  /**
   * `unopenedGraceMs`: how long an instance an earlier run left waits to be opened again
   * (`UNOPENED_GRACE_MS` without it).
   */
  static readonly layerWith = (options: { readonly unopenedGraceMs?: number } = {}) =>
    Layer.effect(
      DataSources,
      Effect.gen(function* () {
        const stores = yield* Stores
        const redactor = yield* Redactor
        const unopenedGraceMs = options.unopenedGraceMs ?? UNOPENED_GRACE_MS
        const statuses = yield* SubscriptionRef.make<ReadonlyArray<DataSourceStatus>>([])
        const registered = new Map<string, Registered>()
        /** The open pages of Daive, by the id each made when it loaded. */
        const pages = new Map<string, PagePresence>()
        /** Counts the changes of pace, by a page or a channel: what wakes the instances that wait. */
        const paceChanges = yield* SubscriptionRef.make(0)
        /**
         * The open channels that speak alone for a data source (`sourceKey`), each by the step it
         * opened at: an instance read since then is kept fresh by their signals.
         */
        const spoken = new Map<string, Set<{ readonly since: number }>>()
        const paceAt = (now: number) => paceOf(pages.values(), now)
        /** The rebuilds each plugin asked of its own store: how many, and the last one. */
        const rebuilds = new Map<string, { readonly count: number; readonly lastAt: number }>()
        /** The rows each plugin wrote itself (`writing`), by plugin. */
        const marks = new Map<string, Marks>()
        /**
         * Counts the ends of writes, the starts of reads and the openings of channels, in their
         * order (`ownWrites.ts`).
         */
        let steps = 0
        const nextStep = () => {
          steps += 1
          return steps
        }
        const marksOf = (owner: string): Marks => marks.get(owner) ?? NO_MARKS
        const setMarks = (owner: string, next: Marks) => {
          if (next.size === 0) marks.delete(owner)
          else marks.set(owner, next)
        }

        /**
         * Whether the read of `instance` that wrote `written` saw the row of `mark`. A read of the
         * instance saw every row it holds; one of some rows, those it gave (`given`) alone.
         */
        const saw = (
          source: Registered,
          instance: Instance,
          written: Written,
          given: ReadonlySet<string> | null,
          mark: Mark,
        ) =>
          Effect.gen(function* () {
            const changes = written.kinds[mark.kind]
            const changed =
              changes !== undefined &&
              (changes.added.some((row) => String(row.id) === mark.id) ||
                changes.changed.some((pair) => String(pair.after.id) === mark.id) ||
                changes.gone.some((gone) => String(gone.row.id) === mark.id))
            if (changed) return true
            if (given !== null) return given.has(markKeyOf(mark.kind, mark.id))
            return yield* stores.holds(source.owner, source.name, instance.key, mark.kind, mark.id)
          })

        /**
         * Once a read that started at `startedAt` was told: the rows it saw that were written
         * before it started are no longer marked. Its failure is logged and clears nothing.
         */
        const settle = (
          source: Registered,
          instance: Instance,
          startedAt: number,
          written: Written,
          given: ReadonlySet<string> | null,
        ) =>
          Effect.gen(function* () {
            const candidates = clearableBy(marksOf(source.owner), startedAt)
            if (candidates.length === 0) return
            const seen = new Set<string>()
            for (const mark of candidates) {
              if (yield* saw(source, instance, written, given, mark)) {
                seen.add(markKeyOf(mark.kind, mark.id))
              }
            }
            // As the marks are now: a write of the same row begun meanwhile keeps it marked.
            const now = marksOf(source.owner)
            setMarks(
              source.owner,
              withoutMarks(
                now,
                clearableBy(now, startedAt).filter((mark) =>
                  seen.has(markKeyOf(mark.kind, mark.id)),
                ),
              ),
            )
          }).pipe(
            Effect.catchCause((cause) =>
              Effect.flatMap(prettyOf(cause), (pretty) =>
                Effect.logError("The rows a plugin wrote itself could not be settled", pretty),
              ),
            ),
          )

        /** Runs `write` with the row marked as the plugin's own, from its start on. */
        const writing = <A, E, R>(
          owner: string,
          kind: string,
          id: RowId,
          write: Effect.Effect<A, E, R>,
        ): Effect.Effect<A, E, R> =>
          Effect.acquireUseRelease(
            // A kind the plugin did not declare dies, as every other name of its store.
            Effect.andThen(
              stores.get(owner, kind, id),
              Effect.sync(() => setMarks(owner, writeBegun(marksOf(owner), kind, id))),
            ),
            () => write,
            () =>
              Effect.sync(() => setMarks(owner, writeEnded(marksOf(owner), kind, id, nextStep()))),
          )

        const idOf = (source: Registered, instance: Instance) =>
          dataSourceId(source.owner, source.name, instance.key)

        const setStatus = (id: string, change: (status: DataSourceStatus) => DataSourceStatus) =>
          SubscriptionRef.update(statuses, (held) =>
            held.map((status) => (status.id === id ? change(status) : status)),
          )
        const addStatus = (status: DataSourceStatus) =>
          SubscriptionRef.update(statuses, (held) =>
            [...held.filter((one) => one.id !== status.id), status].sort((a, b) =>
              a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
            ),
          )
        const removeStatus = (id: string) =>
          SubscriptionRef.update(statuses, (held) => held.filter((one) => one.id !== id))

        const isCurrent = (source: Registered, instance: Instance) =>
          source.instances.get(instance.key) === instance

        /** What a read died of, with every secret Daive knows masked: for the log alone. */
        const prettyOf = (cause: Cause.Cause<unknown>) =>
          Effect.map(redactor.scrubber, (scrub) => scrub(Cause.pretty(cause)))

        /** Whether a channel says what changes of `instance`, which was read since it opened. */
        const isLive = (source: Registered, instance: Instance) => {
          const { readStep } = instance
          if (readStep === null) return false
          const channels = spoken.get(sourceKey(source.owner, source.name)) ?? []
          return [...channels].some(({ since }) => since < readStep)
        }

        /** When `instance` reads next, after the read that ended at `ended`, at the pace of `now`. */
        const dueAfter = (source: Registered, instance: Instance, ended: number, now: number) => {
          const interval = instance.intervals[paceAt(now)]
          if (instance.limitedMs !== null) {
            return nextReadAfterLimit(interval, instance.limitedMs, ended)
          }
          return nextReadAt(
            instance.cadence,
            isLive(source, instance) ? Math.max(interval, CHANNEL_EVERY_MS) : interval,
            ended,
          )
        }

        /**
         * Writes what a read of `instance` gave and tells its reader what it changed: `rowsOnly`
         * for a read of some rows. None when the read is no longer the instance's. Once written,
         * what it changed is told whatever stops the instance meanwhile.
         */
        const keep = (
          source: Registered,
          instance: Instance,
          batch: Batch,
          read: { readonly epoch: number; readonly startedAt: number; readonly rowsOnly: boolean },
        ) =>
          source.telling.withPermits(1)(
            Effect.uninterruptible(
              Effect.gen(function* () {
                const written = yield* stores.apply(
                  source.owner,
                  source.name,
                  instance.key,
                  batch,
                  {
                    current: () => isCurrent(source, instance) && instance.epoch === read.epoch,
                    rowsOnly: read.rowsOnly,
                  },
                )
                if (Option.isNone(written)) return written
                const owner = source.owner
                const mine = (kind: string, row: RowId) => isMarked(marksOf(owner), kind, row)
                if (source.reader.applied !== undefined) {
                  yield* source.reader
                    .applied({
                      source: source.name,
                      key: instance.key,
                      params: instance.params,
                      // As the write found it: a store emptied since the read began
                      // makes it a first one.
                      first: written.value.first,
                      full: batch.full,
                      kinds: written.value.kinds,
                      mine,
                    })
                    .pipe(
                      Effect.provideService(AppliedOwnWrites, { owner, mine }),
                      Effect.catchCause((cause) =>
                        Effect.flatMap(prettyOf(cause), (pretty) =>
                          Effect.logError(
                            `${idOf(source, instance)} was written, and telling what it changed failed`,
                            pretty,
                          ),
                        ),
                      ),
                    )
                }
                // Told as its own; the next reads of these rows are news again.
                yield* settle(
                  source,
                  instance,
                  read.startedAt,
                  written.value,
                  read.rowsOnly ? givenBy(batch) : null,
                )
                return written
              }),
            ),
          )

        /**
         * One read of `instance`, `asked` when someone asked for it: the status follows it, a
         * success is written and told. Gives when it ended.
         */
        const readOnce = (source: Registered, instance: Instance, asked: boolean) =>
          Effect.gen(function* () {
            const id = idOf(source, instance)
            const epoch = instance.epoch
            const state = yield* stores.instance(source.owner, source.name, instance.key)
            const first = state?.first ?? true
            yield* setStatus(id, (status) => ({ ...status, state: "reading", nextAt: null }))
            const context: ReadContext = {
              key: instance.key,
              first,
              asked,
              known: (kind) => stores.known(source.owner, source.name, instance.key, kind),
            }
            // Before the service is asked: a write that ended before this is one this read sees.
            const startedAt = nextStep()
            const exit = yield* Effect.exit(
              Effect.gen(function* () {
                const batch = yield* source.reader.read(instance.params, context)
                return yield* keep(source, instance, batch, { epoch, startedAt, rowsOnly: false })
              }),
            )
            const at = yield* Clock.currentTimeMillis
            // Closed or opened again while it read: this read counts for nothing.
            if (!isCurrent(source, instance)) return at
            const wasFailing = instance.cadence.failingSince !== null
            if (Exit.isSuccess(exit)) {
              // Its store was emptied while it read: not written, and read again at once.
              if (Option.isNone(exit.value)) return at
              if (wasFailing) {
                yield* Effect.logInfo("A data source reads again").pipe(
                  Effect.annotateLogs({ source: id }),
                )
              }
              const { rows } = exit.value.value
              instance.cadence = afterSuccess(instance.cadence, at)
              instance.limitedMs = null
              instance.rowsLimitedUntil = null
              instance.readStep = startedAt
              yield* setStatus(id, (status) => ({
                ...status,
                state: "ok",
                readAt: at,
                failingSince: null,
                message: null,
                nextAt: dueAfter(source, instance, at, at),
                rows,
                live: isLive(source, instance),
              }))
              return at
            }
            const { cause } = exit
            // An interruption seen here is the reader's own: one of the instance stops this fiber before
            // it gets here. It counts as a failed read, as by a bug.
            if (!Cause.hasFails(cause)) {
              yield* Effect.flatMap(prettyOf(cause), (pretty) =>
                Effect.logError(`${id} died while reading`, pretty),
              )
            }
            // A sentence is by reference only; one that quotes what the service said is scrubbed.
            const message = scrubbedText(yield* redactor.scrubber, failureOf(cause))
            instance.readStep = null
            const limit = limitOf(cause)
            if (limit !== null) {
              // The service goes well and gave an hour: not a failure, nothing doubles, and the
              // next read is due when it asked.
              instance.limitedMs = limit
              yield* setStatus(id, (status) => ({
                ...status,
                state: "limited",
                message,
                nextAt: dueAfter(source, instance, at, at),
                live: false,
              }))
              return at
            }
            instance.limitedMs = null
            if (!wasFailing) {
              yield* Effect.logWarning("A data source is failing").pipe(
                Effect.annotateLogs({ source: id }),
              )
            }
            instance.cadence = afterFailure(instance.cadence, at)
            const since = instance.cadence.failingSince ?? at
            yield* stores.failed(source.owner, source.name, instance.key, since, message)
            yield* setStatus(id, (status) => ({
              ...status,
              state: "failing",
              failingSince: since,
              message,
              nextAt: dueAfter(source, instance, at, at),
              live: false,
            }))
            return at
          })

        /**
         * A read that died outside what its reader does (the store, the status): logged, and
         * kept as a failure, so that the instance backs off and reads again. Gives when it ended.
         */
        const died = (source: Registered, instance: Instance, cause: Cause.Cause<unknown>) =>
          Effect.gen(function* () {
            const id = idOf(source, instance)
            yield* Effect.flatMap(prettyOf(cause), (pretty) =>
              Effect.logError(`${id} died while reading`, pretty),
            )
            const at = yield* Clock.currentTimeMillis
            if (!isCurrent(source, instance)) return at
            instance.limitedMs = null
            instance.readStep = null
            instance.cadence = afterFailure(instance.cadence, at)
            const since = instance.cadence.failingSince ?? at
            yield* setStatus(id, (status) => ({
              ...status,
              state: "failing",
              failingSince: since,
              message: PlatformMessages.text("unexpected"),
              nextAt: dueAfter(source, instance, at, at),
              live: false,
            }))
            return at
          })

        /** For each of `rows`, the row of its source's kinds through which `instance` holds it. */
        const heldThrough = (source: Registered, instance: Instance, rows: ReadonlyArray<RowRef>) =>
          Effect.forEach(rows, (row) =>
            stores.heldThrough(source.owner, source.name, instance.key, row.kind, row.id),
          )

        /** Whether `instance` holds every one of `rows`; `false` when the store does not answer. */
        const holdsAll = (source: Registered, instance: Instance, rows: ReadonlyArray<RowRef>) =>
          heldThrough(source, instance, rows).pipe(
            Effect.map((through) => !through.includes(null)),
            Effect.catchCause((cause) =>
              Cause.hasInterruptsOnly(cause) ? Effect.failCause(cause) : Effect.succeed(false),
            ),
          )

        /**
         * Reads the rows `rows` of `instance` again, and only them: its cadence, when it was last
         * read and its failures stay as they were. `whole` when that takes a whole read instead;
         * `limited` when the service asked to wait; `failed` when it gave nothing. A row the instance
         * no longer holds is left.
         */
        const readRowsOnce = (
          source: Registered,
          instance: Instance,
          rows: ReadonlyArray<RowRef>,
          asked: boolean,
        ): Effect.Effect<"read" | "whole" | "limited" | "failed"> =>
          Effect.gen(function* () {
            const { readRows } = source.reader
            if (readRows === undefined) return "whole" as const
            const through = yield* heldThrough(source, instance, rows)
            const held = distinctRows(through.filter((row) => row !== null))
            if (held.length === 0) return "read" as const
            if (held.length > ROWS_MAX) return "whole" as const
            const id = idOf(source, instance)
            const epoch = instance.epoch
            // Before the service is asked, as for a whole read.
            const startedAt = nextStep()
            const batch = yield* readRows(instance.params, held, {
              key: instance.key,
              first: false,
              asked,
              known: (kind) => stores.known(source.owner, source.name, instance.key, kind),
            })
            if (batch === null) return "whole" as const
            if (batch.full) {
              yield* Effect.logError(
                `${id} gave a full batch for a read of some rows: a bug of the plugin, not written`,
              )
              return "failed" as const
            }
            const written = yield* keep(source, instance, batch, {
              epoch,
              startedAt,
              rowsOnly: true,
            })
            instance.rowsLimitedUntil = null
            if (Option.isSome(written) && isCurrent(source, instance)) {
              const total = written.value.rows
              yield* setStatus(id, (status) => ({ ...status, rows: total }))
            }
            return "read" as const
          }).pipe(
            Effect.catchCause((cause) =>
              Effect.gen(function* () {
                // An interruption seen here is the reader's own, as in `readOnce`.
                // The rows stay as they were; the next whole read says what goes wrong.
                const pretty = yield* prettyOf(cause)
                const told = `${idOf(source, instance)} could not read some rows again`
                yield* Option.exists(
                  Cause.findErrorOption(cause),
                  (failed) => failed._tag === "SourceFailed",
                )
                  ? Effect.logDebug(told, pretty)
                  : Effect.logError(told, pretty)
                const limit = limitOf(cause)
                if (limit === null) return "failed" as const
                instance.rowsLimitedUntil = (yield* Clock.currentTimeMillis) + limit
                return "limited" as const
              }),
            ),
            Effect.tap(() =>
              Effect.map(Clock.currentTimeMillis, (at) => {
                instance.rowsAt = at
              }),
            ),
          )

        /** Waits until the pace changes from the change `seen` on. */
        const paceChanged = (seen: number) =>
          SubscriptionRef.changes(paceChanges).pipe(
            Stream.filter((count) => count !== seen),
            Stream.take(1),
            Stream.runDrain,
          )

        const tellDone = (answered: ReadonlyArray<Wanted>) =>
          Effect.forEach(
            answered,
            (one) => (one.done === null ? Effect.void : Deferred.succeed(one.done, undefined)),
            { discard: true },
          )

        /** Wants a read of `instance` now. */
        const want = (instance: Instance, wanted: Wanted) =>
          Effect.suspend(() => {
            instance.wanted = [...instance.wanted, wanted]
            return Effect.asVoid(Queue.offer(instance.bell, undefined))
          })

        /**
         * Waits until `instance`, whose last read ended at `ended`, is to be read again, by the
         * interval of the pace or less when someone asks, a signal comes or the pace gets warmer
         * meanwhile: what is due by the new pace's interval is read at once. The rows wanted or
         * rung are read meanwhile, unless they take a whole read.
         */
        const untilNextRead = (source: Registered, instance: Instance, ended: number) =>
          Effect.gen(function* () {
            const id = idOf(source, instance)
            // What the read's own status said, unless the read counted for nothing.
            let shown: number | null = dueAfter(source, instance, ended, ended)
            while (isCurrent(source, instance)) {
              const seen = yield* SubscriptionRef.get(paceChanges)
              const now = yield* Clock.currentTimeMillis
              const due = dueAfter(source, instance, ended, now)
              // What is wanted is read where it is kept, never off the bell: a ring may be lost
              // to the race below, a wanted read may not.
              const { wanted } = instance
              const rows = wanted.flatMap((one) => one.rows ?? [])
              if (due <= now || wanted.some((one) => one.rows === null)) return
              if (wanted.length > 0) {
                instance.wanted = []
                const asked = wanted.some((one) => one.asked)
                if ((yield* readRowsOnce(source, instance, rows, asked)) === "whole") {
                  instance.wanted = [...wanted, ...instance.wanted]
                  return
                }
                yield* tellDone(wanted)
                continue
              }
              if (due !== shown) {
                shown = due
                yield* setStatus(id, (status) => ({ ...status, nextAt: due }))
              }
              // An instance that fails reads when its backoff says: that read covers the signals.
              if (instance.cadence.failures > 0) instance.rung = null
              const { rung } = instance
              let wakeAt = due
              if (rung !== null) {
                const { limitedMs, rowsLimitedUntil } = instance
                // A row it does not hold may be a new one: only a whole read finds it, and says
                // it when the store does not answer.
                const whole =
                  rung.whole ||
                  limitedMs !== null ||
                  source.reader.readRows === undefined ||
                  !(yield* holdsAll(source, instance, rung.rows))
                const rungDue = ringDueAt({
                  since: rung.since,
                  whole,
                  wholeAt: ended,
                  rowsAt: instance.rowsAt,
                  limitedUntil: limitedMs === null ? rowsLimitedUntil : ended + limitedMs,
                })
                if (rungDue <= now) {
                  if (whole) return
                  instance.rung = null
                  const outcome = yield* readRowsOnce(source, instance, rung.rows, false)
                  // Still to be read: in whole, or once the service lets it. What rang meanwhile
                  // is gathered with it. One that failed is read in whole too: the service does
                  // not say it again, and that read says what goes wrong.
                  if (outcome !== "read") {
                    instance.rung = gathered(instance.rung, {
                      ...rung,
                      whole: outcome !== "limited",
                    })
                  }
                  continue
                }
                wakeAt = Math.min(due, rungDue)
              }
              yield* Effect.raceFirst(
                Effect.sleep(wakeAt - now),
                Effect.raceFirst(Queue.take(instance.bell), paceChanged(seen)),
              )
            }
          })

        /** Reads, waits until the next read is due or wanted, and so on. */
        const loop = (source: Registered, instance: Instance) =>
          Effect.gen(function* () {
            let answering: ReadonlyArray<Wanted> = []
            // Until it is closed or opened again: what stops it may not reach it at once.
            while (isCurrent(source, instance)) {
              // What rang until now is covered by this read; what rings from now on may not be.
              const covered = instance.rung
              instance.rung = null
              const ended = yield* readOnce(
                source,
                instance,
                answering.some((one) => one.asked),
              ).pipe(
                Effect.catchCause((cause) =>
                  Cause.hasInterruptsOnly(cause)
                    ? Effect.failCause(cause)
                    : died(source, instance, cause),
                ),
                Effect.ensuring(tellDone(answering)),
              )
              // Unless the service asked to wait: it is read once that passed.
              if (covered !== null && instance.limitedMs !== null) {
                instance.rung = gathered(instance.rung, covered)
              }
              yield* untilNextRead(source, instance, ended)
              answering = instance.wanted
              instance.wanted = []
            }
          })

        /**
         * The loop of `instance`, watched: should it die all the same, that is logged, the
         * instance says it fails, and nobody waits for a read of it any more.
         */
        const supervised = (source: Registered, instance: Instance) =>
          loop(source, instance).pipe(
            Effect.catchCause((cause) =>
              Cause.hasInterruptsOnly(cause)
                ? Effect.failCause(cause)
                : Effect.gen(function* () {
                    yield* died(source, instance, cause)
                    yield* Deferred.succeed(instance.stopped, undefined)
                    const waiting = instance.wanted
                    instance.wanted = []
                    yield* tellDone(waiting)
                  }),
            ),
          )

        /** The instance is no longer read; those who wait for a read of it wait no more. */
        const stop = (source: Registered, instance: Instance) =>
          Effect.gen(function* () {
            if (isCurrent(source, instance)) source.instances.delete(instance.key)
            yield* Deferred.succeed(instance.stopped, undefined)
            yield* removeStatus(idOf(source, instance))
            // Not waited for: the one that stops it may be its own `applied`.
            yield* Effect.forkDetach(Scope.close(instance.scope, Exit.void))
          })

        /**
         * Asks `instance` for a read now, of `rows` alone when given, and waits until it ended or
         * the instance closed.
         */
        const readNow = (instance: Instance, rows: ReadonlyArray<RowRef> | null = null) =>
          Effect.gen(function* () {
            const done = yield* Deferred.make<void>()
            yield* want(instance, { asked: true, rows, done })
            yield* Effect.raceFirst(Deferred.await(done), Deferred.await(instance.stopped))
          })

        const readAll = (instances: ReadonlyArray<Instance>) =>
          Effect.forEach(instances, (instance) => readNow(instance), {
            concurrency: "unbounded",
            discard: true,
          })

        const openInstance = <P>(
          source: Registered,
          key: string,
          params: P,
          everyMs: number | undefined,
        ) =>
          source.opening.withPermits(1)(
            Effect.gen(function* () {
              const paramsJson = stableJson(params)
              const open = source.instances.get(key)
              if (open !== undefined && open.paramsJson === paramsJson) {
                open.intervals = intervalsOf(everyMs)
                yield* Queue.offer(open.bell, undefined)
                return
              }
              if (open !== undefined) yield* stop(source, open)
              const state = yield* stores.open(source.owner, source.name, key, params)
              const instance: Instance = {
                key,
                params,
                paramsJson,
                intervals: intervalsOf(everyMs),
                cadence: {
                  failures: state.failingSince === null ? 0 : 1,
                  failingSince: state.failingSince,
                  readAt: state.readAt,
                },
                limitedMs: null,
                readStep: null,
                epoch: 0,
                wanted: [],
                rung: null,
                rowsAt: null,
                rowsLimitedUntil: null,
                bell: yield* Queue.sliding<void>(1),
                stopped: yield* Deferred.make<void>(),
                scope: yield* Scope.fork(source.scope),
              }
              source.instances.set(key, instance)
              yield* addStatus({
                id: dataSourceId(source.owner, source.name, key),
                owner: source.owner,
                source: source.name,
                key,
                label: source.label,
                state: "idle",
                readAt: state.readAt,
                failingSince: state.failingSince,
                message: state.message,
                nextAt: null,
                rows: state.rows,
                live: false,
              })
              yield* Effect.forkIn(supervised(source, instance), instance.scope)
            }),
          )

        const closeInstance = (source: Registered, key: string) =>
          source.opening.withPermits(1)(
            Effect.gen(function* () {
              const open = source.instances.get(key)
              if (open !== undefined) yield* stop(source, open)
              yield* stores.close(source.owner, source.name, key)
            }),
          )

        /** The instances an earlier run left and nobody opened again are closed. */
        const closeUnopened = (source: Registered) =>
          source.opening.withPermits(1)(
            Effect.gen(function* () {
              for (const key of yield* stores.instances(source.owner, source.name)) {
                if (source.instances.has(key)) continue
                yield* stores.close(source.owner, source.name, key)
                yield* Effect.logInfo("An instance nobody opened again is closed").pipe(
                  Effect.annotateLogs({ source: dataSourceId(source.owner, source.name, key) }),
                )
              }
            }),
          )

        // Generic, which `Effect.fn` would erase: the span is named by hand, as `Effect.fn` would.
        const source = <P>(owner: string, name: string, reader: DataSourceReader<P>) =>
          Effect.gen(function* () {
            const declared = yield* stores.source(owner, name)
            const named = sourceKey(owner, name)
            if (registered.has(named)) {
              return yield* Effect.die(
                new Error(`${owner} gives its data source ${name} two readers.`),
              )
            }
            const scope = yield* Effect.scope
            const made: Registered = {
              owner,
              name,
              label: declared.label,
              // The parameters are the plugin's own: the core only hands them back.
              reader: reader as DataSourceReader<unknown>,
              scope,
              instances: new Map(),
              opening: yield* Semaphore.make(1),
              telling: yield* Semaphore.make(1),
            }
            registered.set(named, made)
            // Its permit to tell first: a write already made is told whole before it stops (its
            // plugin unloaded, or swapped for a new version), or the event would be lost for good.
            yield* Effect.addFinalizer(() =>
              made.telling.withPermits(1)(
                Effect.gen(function* () {
                  if (registered.get(named) === made) registered.delete(named)
                  for (const instance of [...made.instances.values()]) yield* stop(made, instance)
                }),
              ),
            )
            yield* Effect.forkScoped(
              Effect.andThen(Effect.sleep(unopenedGraceMs), closeUnopened(made)),
            )
            const mine = (status: DataSourceStatus) =>
              status.owner === owner && status.source === name
            const handle: DataSourceHandle<P> = {
              open: (key, params, opening) =>
                openInstance(made, key, params, opening?.everyMs).pipe(
                  Effect.withSpan("store.DataSources.open", {
                    attributes: { owner, source: name },
                  }),
                ),
              close: (key) =>
                closeInstance(made, key).pipe(
                  Effect.withSpan("store.DataSources.close", {
                    attributes: { owner, source: name },
                  }),
                ),
              refresh: (key) =>
                Effect.suspend(() => {
                  const one = key === undefined ? undefined : made.instances.get(key)
                  return readAll(
                    key === undefined
                      ? [...made.instances.values()]
                      : one === undefined
                        ? []
                        : [one],
                  )
                }).pipe(
                  Effect.withSpan("store.DataSources.refresh", {
                    attributes: { owner, source: name },
                  }),
                ),
              writing: (kind, id, write) =>
                writing(owner, kind, id, write).pipe(
                  Effect.withSpan("store.DataSources.writing", {
                    attributes: { owner, source: name, kind },
                  }),
                ),
              statuses: SubscriptionRef.changes(statuses).pipe(
                Stream.map((all) => all.filter(mine)),
                Stream.changesWith(
                  (a, b) => a.length === b.length && a.every((s, i) => s === b[i]),
                ),
              ),
            }
            return handle
          }).pipe(Effect.withSpan("store.DataSources.source", { attributes: { owner, name } }))

        const refresh = Effect.fn("store.DataSources.refresh")(function* (id?: string) {
          const open = [...registered.values()].flatMap((one) =>
            [...one.instances.values()].map((instance) => ({ id: idOf(one, instance), instance })),
          )
          const asked = id === undefined ? open : open.filter((one) => one.id === id)
          if (id !== undefined && asked.length === 0) {
            return yield* new Refused({ message: StoreMessages.text("unknownSource") })
          }
          yield* readAll(asked.map((one) => one.instance))
        })

        const refreshOf = Effect.fn("store.DataSources.refreshOf")(function* (
          owner: string,
          name?: string,
        ) {
          yield* readAll(
            [...registered.values()]
              .filter((one) => one.owner === owner && (name === undefined || one.name === name))
              .flatMap((one) => [...one.instances.values()]),
          )
        })

        const refreshRowOf = Effect.fn("store.DataSources.refreshRowOf")(function* (
          owner: string,
          kind: string,
          id: RowId,
        ) {
          const holding: Array<{ readonly one: Registered; readonly instance: Instance }> = []
          for (const one of registered.values()) {
            if (one.owner !== owner) continue
            for (const instance of [...one.instances.values()]) {
              if (yield* stores.holds(owner, one.name, instance.key, kind, id)) {
                holding.push({ one, instance })
              }
            }
          }
          if (holding.length === 0) return false
          const alone = holding.filter(({ one }) => one.reader.readRows !== undefined)
          if (alone.length === 0) {
            yield* readAll(holding.map(({ instance }) => instance))
            return true
          }
          // One reads it for all. Should the row leave that one, whoever still holds it reads it:
          // it would otherwise stay there as it was.
          const others = holding.filter((held) => !alone.includes(held))
          for (const { one, instance } of [...alone, ...others]) {
            if (!(yield* stores.holds(owner, one.name, instance.key, kind, id))) continue
            yield* readNow(instance, one.reader.readRows === undefined ? null : [{ kind, id }])
            if (yield* stores.holds(owner, one.name, instance.key, kind, id)) break
          }
          return true
        })

        const ring = Effect.fn("store.DataSources.ring")(function* (
          owner: string,
          name: string,
          what: { readonly key?: string; readonly rows?: ReadonlyArray<RowRef> } = {},
        ) {
          const one = registered.get(sourceKey(owner, name))
          if (one === undefined) return
          const { key } = what
          const open = [...one.instances.values()].filter(
            (instance) => key === undefined || instance.key === key,
          )
          const now = yield* Clock.currentTimeMillis
          const tell = (instance: Instance, rows: ReadonlyArray<RowRef> | null) =>
            Effect.suspend(() => {
              instance.rung = gathered(instance.rung, rungOf(rows, now))
              return Effect.asVoid(Queue.offer(instance.bell, undefined))
            })
          const kinds = (yield* stores.schema(owner))?.kinds
          const rows = what.rows ?? []
          if (rows.length === 0 || rows.some((row) => kinds?.has(row.kind) !== true)) {
            yield* Effect.forEach(open, (instance) => tell(instance, null), { discard: true })
            return
          }
          for (const row of rows) {
            let holder: Instance | undefined
            for (const instance of open) {
              if (yield* stores.holds(owner, name, instance.key, row.kind, row.id)) {
                holder = instance
                break
              }
            }
            yield* Effect.forEach(
              holder === undefined ? open : [holder],
              (instance) => tell(instance, [row]),
              { discard: true },
            )
          }
        })

        const spokenFor = Effect.fn("store.DataSources.spokenFor")(function* (
          owner: string,
          names: ReadonlyArray<string>,
          alone: boolean,
        ) {
          const keys = names.map((name) => sourceKey(owner, name))
          /** Their open instances, now: a source may get its reader after its channel opened. */
          const open = () =>
            keys.flatMap((key) => {
              const source = registered.get(key)
              return source === undefined
                ? []
                : [...source.instances.values()].map((instance) => ({ source, instance }))
            })
          if (alone) {
            const channel = { since: nextStep() }
            yield* Effect.acquireRelease(
              Effect.sync(() => {
                for (const key of keys) {
                  const channels = spoken.get(key) ?? new Set()
                  spoken.set(key, channels.add(channel))
                }
              }),
              () =>
                Effect.gen(function* () {
                  for (const key of keys) {
                    const channels = spoken.get(key)
                    channels?.delete(channel)
                    if (channels?.size === 0) spoken.delete(key)
                  }
                  for (const { source, instance } of open()) {
                    const live = isLive(source, instance)
                    yield* setStatus(idOf(source, instance), (status) => ({ ...status, live }))
                  }
                  // Each reads at the pace of now again: at once, when it is late by it.
                  yield* SubscriptionRef.update(paceChanges, (count) => count + 1)
                }),
            )
          }
          const now = yield* Clock.currentTimeMillis
          for (const { instance } of open()) {
            // The service asked to wait: read once that passed, as a signal of the whole.
            if (instance.limitedMs !== null) {
              instance.rung = gathered(instance.rung, rungOf(null, now))
              yield* Queue.offer(instance.bell, undefined)
            } else {
              yield* want(instance, { asked: false, rows: null, done: null })
            }
          }
        })

        const setPresence = Effect.fn("store.DataSources.setPresence")(function* (
          page: string,
          presence: Presence,
        ) {
          const now = yield* Clock.currentTimeMillis
          const before = paceAt(now)
          // The pages gone for long are forgotten, so that the map holds only open ones.
          for (const [id, held] of pages) {
            if (now - held.at > PRESENCE_TTL_MS) pages.delete(id)
          }
          if (presence === "away") pages.delete(page)
          else pages.set(page, { presence, at: now })
          const after = paceAt(now)
          yield* Effect.annotateCurrentSpan({ presence, pace: after, pages: pages.size })
          if (after !== before) yield* SubscriptionRef.update(paceChanges, (count) => count + 1)
        })

        const rebuild = Effect.fn("store.DataSources.rebuild")(function* (owner: string) {
          const emptied = [...registered.values()].flatMap((one) =>
            one.owner === owner
              ? [...one.instances.values()].map((instance) => ({ one, instance }))
              : [],
          )
          // Every read under way is stale before the store is emptied, none in between: what one
          // gave is not written into the emptied store as though it were no first read.
          for (const { instance } of emptied) {
            instance.epoch += 1
            instance.readStep = null
          }
          yield* stores.empty(owner)
          for (const { one, instance } of emptied) {
            yield* setStatus(idOf(one, instance), (status) => ({
              ...status,
              readAt: null,
              rows: 0,
              live: false,
            }))
            yield* want(instance, { asked: false, rows: null, done: null })
          }
        })

        /**
         * A rebuild the plugin asks of its own store: done at once the first time, then no
         * sooner than `rebuildDueAt` says. One asked too soon is not done, and is logged: rows
         * the plugin writes and cannot read back are its bug, which no rebuild repairs.
         */
        const rebuildFor = (owner: string) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const before = rebuilds.get(owner)
            if (now < rebuildDueAt(before?.count ?? 0, before?.lastAt ?? null)) {
              yield* Effect.logError(
                "A plugin asks to rebuild its store again so soon: not rebuilt",
              ).pipe(Effect.annotateLogs({ store: owner, rebuilds: before?.count ?? 0 }))
              return
            }
            rebuilds.set(owner, { count: (before?.count ?? 0) + 1, lastAt: now })
            // A plugin without a store has nothing to rebuild.
            yield* Effect.ignore(rebuild(owner))
          }).pipe(Effect.withSpan("store.Store.rebuild", { attributes: { owner } }))

        const facetOf = Effect.fn("store.DataSources.facetOf")(function* (owner: string) {
          const facet: Omit<Store["Service"], "channel"> = {
            source: (name, reader) => source(owner, name, reader),
            get: (kind, id) => stores.get(owner, kind, id),
            rows: (query) => stores.rows(owner, query),
            count: (query) => stores.count(owner, query),
            watch: (query) => stores.watch(owner, query),
            lazyReader: (kind, field, read) => stores.lazyReader(owner, kind, field, read),
            lazy: (kind, id, field) => stores.lazy(owner, kind, id, field),
            rebuild: rebuildFor(owner),
          }
          return yield* Effect.succeed(facet)
        })

        return DataSources.of({
          source,
          statuses: SubscriptionRef.changes(statuses),
          refresh,
          refreshOf,
          refreshRowOf,
          ring,
          spokenFor,
          setPresence,
          rebuild,
          facetOf,
        })
      }),
    )

  static readonly layer = DataSources.layerWith()
}
