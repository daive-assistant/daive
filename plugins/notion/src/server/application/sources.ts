import { isDeepStrictEqual } from "node:util"
import { type DataSourceStatus, Refused, type RemoteFailed, type Text } from "@daive/sdk/contracts"
import {
  type Applied,
  type Batch,
  type Connection,
  type DataSourceHandle,
  PluginSettings,
  type ReadContext,
  type RemoteError,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import {
  Clock,
  Data,
  Duration,
  Effect,
  Option,
  Schedule,
  type Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { NotionMessages as M } from "../../messages.ts"
import {
  type Account,
  type DatabaseInfo,
  FOLLOWED,
  type Follow,
  type FollowedParams,
  type FollowState,
  type NotionPage,
  OPENED,
  type OpenedParams,
  PAGE,
  PAGES_AT_MOST,
  type PageText,
  type Person,
  type ReadFailure,
  ROWS_AT_MOST,
} from "../../shared/index.ts"
import type { NotionApi, NotionConnection } from "../adapters/rest.ts"
import {
  batchRowOfPass,
  CALMLY_MS,
  CHANGES_MARGIN_MS,
  CLOSELY_MS,
  isWholeDue,
  pagesToRead,
  passRowOf,
  pastTheMost,
  shapedBy,
} from "../domain/copy.ts"
import { goneOf } from "../domain/guess.ts"
import {
  batchRowOf,
  databaseRowOf,
  type PageRow,
  pageOf,
  pageRowOf,
  propertiesOf,
  textRowOf,
} from "../domain/rows.ts"
import { filterOfView } from "../domain/viewFilter.ts"
import type { Drifts } from "./drift.ts"
import { type DatabaseFollow, type Follows, isDatabase, statusOf, useOfPage } from "./follows.ts"
import { connectionTokenError, readSettings, sayFailure } from "./settings.ts"
import type { Shown } from "./shown.ts"
import type { Work } from "./work.ts"

/**
 * The copy of Notion in the store, and who reads it: the source `followed`, one instance per
 * followed database, and the source `opened`, one per page followed alone, opened, watched or kept
 * by a space. It opens and closes them as those change, reads who the token is, and gives what the
 * copy holds. It shows nothing to Claude and tells nobody: it hands each page it read again to
 * `drifts.seen`.
 *
 * - `followed`: the whole list first, when asked and every hour (the view and the shape of the
 *   database read again with it, one database at a time), else what changed since the last read
 *   minus two minutes; `ROWS_AT_MOST` rows, latest edit first.
 * - `opened`: the page, its text and its comments, each time: every minute while it is on screen
 *   or watched, every hour otherwise; `OPENED_AT_MOST` at most, those on screen or watched first,
 *   then those followed, then the latest opened.
 * - another account's token empties the store, never what I follow.
 *
 * The key of a `followed` instance is `Follow.id`, and it is opened again as soon as
 * `follows.changes` tells, so that the store drops the rows of the view before. `api.page` gives
 * every property: only those of `propertiesOf` are kept, or `opened` and `followed` would write two
 * different rows of one page.
 */

/** Which account a token is, as `follows.json` keeps it: no name. */
export const accountIdOf = (account: Account): string =>
  `${account.workspace.id}/${account.user.id}`

/** A page of the copy, as what I follow shows it: the entity of the kind `notion.page`. */
export interface HeldPage {
  readonly page: NotionPage
  /** The followed thing it is shown by, the first when there are several; `null`: only opened. */
  readonly follow: Follow | null
  /** The source it is a row of, for the names of its properties; `null` for a page alone. */
  readonly database: DatabaseInfo | null
  /** Nobody may edit it in Notion; the API still can. */
  readonly locked: boolean
}

export interface Sources {
  /** Who the token is; `null` until Notion said it. */
  readonly account: () => Account | null
  /** Why nothing at all can be read now (the token, the vault, the network); `null` otherwise. */
  readonly failure: () => ReadFailure | null
  /** What I follow, in order, and how each reads. */
  readonly states: Effect.Effect<ReadonlyArray<FollowState>>
  /** A page the copy holds; `null` when it does not. Whether it is shown is `shown`'s to say. */
  readonly held: (id: string) => Effect.Effect<HeldPage | null>
  /** Its text as last read; `null` when it never was. */
  readonly text: (id: string) => Effect.Effect<PageText | null>
  /** Why its last read failed; `null` when it did not. */
  readonly failureOf: (id: string) => ReadFailure | null
  /** The rows of a followed database, latest edit first, as that follow shows them. */
  readonly rows: (follow: string) => Effect.Effect<ReadonlyArray<HeldPage>>
  /** A source the copy holds. */
  readonly database: (source: string) => Effect.Effect<DatabaseInfo | null>
  /** Everyone the copy names (in a property, a comment), and me, those without a name left out. */
  readonly people: Effect.Effect<ReadonlyArray<Person>>
  /**
   * What the catalog holds: of each followed database, the rows not done and those opened, 500 at
   * most, latest edit first; the pages followed alone or opened; what a space follows of those. At
   * once, then on every change.
   */
  readonly published: Stream.Stream<ReadonlyArray<HeldPage>>
  /**
   * Reads the page `id` now, its text and its comments, and keeps it read as `opened` says. Only
   * for a page that is shown or that I am opening: anything else is read by `pages.read`, which
   * keeps nothing. Refused with why when Notion does not give it.
   */
  readonly read: (id: string) => Effect.Effect<void, Refused>
  /** Reads soon what changed in the databases I follow on `source`, without waiting: a new row. */
  readonly changed: (source: string) => Effect.Effect<void>
  /** The page is on screen until the scope closes: read every minute meanwhile. */
  readonly onScreen: (id: string) => Effect.Effect<void, never, Scope.Scope>
  /** The pages a space follows: kept read while it does and they are shown, never shown by it. */
  readonly keep: (ids: ReadonlyArray<string>) => Effect.Effect<void>
  /** Runs `write`, Daive's own write to the page `id`: what it changes is not news. */
  readonly writing: <A, E, R>(id: string, write: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  /**
   * The page `id` as Notion has it now, with its text and its comments: of any page, whoever asks
   * for it answers that it may. Nothing of it is kept.
   */
  readonly live: (
    id: string,
    options?: { readonly transcript?: boolean },
  ) => Effect.Effect<{ readonly held: HeldPage; readonly text: PageText }, Refused>
  /** At once, then after each change of the copy, of a read's end or of the account. */
  readonly changes: Stream.Stream<void>
}

/** How long a page that leaves the screen is still read closely: it often comes back. */
const LINGER = Duration.seconds(30)

/** How long the first read of a page is waited for, at most. */
const FIRST_READ = Duration.seconds(90)

/** When Notion is asked again after a limit that does not say how long. */
const LIMITED_MS = 60_000

/** How many reads ask Notion at once, whole lists aside: it takes about three questions a second. */
const AT_ONCE = 2

/** What a read that asked nothing gives: the copy stays as it is. */
const NOTHING: Batch = { full: false, rows: {} }

/** Why something could not be read, but for when it is read again. */
type Trouble = Omit<ReadFailure, "nextAt">

/** Whether it holds for all of Notion, not for what was asked alone. */
const isOfAll = ({ kind }: Trouble): boolean => kind !== "missing" && kind !== "failed"

const kindOf = (error: RemoteError): ReadFailure["kind"] => {
  if (sayFailure(error) !== null) return "connection"
  switch (error.reason) {
    case "refused":
    case "limited":
    case "unreachable":
      return error.reason
    case "secret":
      return "locked"
    case "forbidden":
    case "missing":
      return "missing"
    case "failed":
    case "unexpected":
      return "failed"
  }
}

/** Notion does not take the filter of the view, or Daive a part only of it, which I did not accept. */
class FilterRefused extends Data.TaggedError("FilterRefused")<{ readonly message: Text }> {}

/** An instance of one of the two sources, among all of them. */
const nameOf = (source: string, key: string): string => `${source}:${key}`

interface Instance {
  /** Its parameters, as one text. */
  readonly params: string
  readonly everyMs: number
}

/** An instance as what I follow and opened asks for it. */
interface Wanted extends Instance {
  readonly open: Effect.Effect<void>
}

export const makeSources = ({
  api,
  connection,
  follows,
  shown,
  drifts,
}: {
  readonly api: NotionApi
  readonly connection: Connection<NotionConnection>
  readonly follows: Follows
  readonly shown: Shown
  readonly work: Work
  readonly drifts: Drifts
}): Effect.Effect<Sources, never, Store | PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    const store = yield* Store
    const settings = yield* PluginSettings
    const scope = yield* Effect.scope

    /** Counts what `changes` tells, and what changed of the rows, the texts and the databases. */
    const version = yield* SubscriptionRef.make(0)
    const copy = yield* SubscriptionRef.make(0)
    const tell = SubscriptionRef.update(version, (n) => n + 1)
    const copyChanged = Effect.andThen(
      SubscriptionRef.update(copy, (n) => n + 1),
      tell,
    )

    const databases = (): ReadonlyArray<DatabaseFollow> => follows.all().filter(isDatabase)

    // ——— Why a read failed ———

    /** Why the last read of each instance failed. */
    const failures = new Map<string, Trouble>()
    /** Why nothing at all can be read, since when: until a read succeeds. */
    let trouble: (Trouble & { readonly nextAt: number }) | null = null
    /** How each instance stands, as the store says it. */
    let statuses: ReadonlyMap<string, DataSourceStatus> = new Map()
    /** When an instance whose last read failed reads next. */
    const retryOf = (status: DataSourceStatus | undefined): number | null =>
      status?.state === "failing" || status?.state === "limited" ? status.nextAt : null

    /** `error` in the words of the plugin; `missing`: what is said of something no longer there. */
    const troubleOf = (error: RemoteError, missing: Text): Trouble => {
      const kind = kindOf(error)
      switch (kind) {
        case "refused":
          return { kind, message: M.text("state.refused") }
        case "limited":
          return {
            kind,
            message: M.text("state.limited", { inMs: error.retryAfterMs ?? LIMITED_MS }),
          }
        case "unreachable":
          return { kind, message: M.text("state.offlineNever") }
        case "missing":
          return { kind, message: missing }
        default:
          return { kind, message: connection.failedOf(error).message }
      }
    }

    const noteTrouble = (found: Trouble, error: RemoteError) =>
      Effect.gen(function* () {
        if (!isOfAll(found)) return
        const now = yield* Clock.currentTimeMillis
        trouble = { ...found, nextAt: now + (error.retryAfterMs ?? LIMITED_MS) }
        yield* tell
      })

    // ——— Who the token is ———

    let account: Account | null = null
    /** Notion said who the token is, since what it is may have changed. */
    let identified = false
    /** Raised each time the connection may be another: a read under way then starts again. */
    let epoch = 0
    const identifying = yield* Semaphore.make(1)

    /** Who the token is, asked once: nothing is read for another account than the copy's. */
    const identify = (notion: NotionConnection): Effect.Effect<Account, RemoteError> =>
      identifying.withPermits(1)(
        Effect.gen(function* () {
          if (identified && account !== null) {
            yield* follows.setAccount(accountIdOf(account))
            return account
          }
          const started = epoch
          const owner = yield* api.me(notion)
          if (owner._tag === "Connection") return yield* connectionTokenError()
          account = owner.account
          identified = epoch === started
          trouble = null
          yield* follows.setAccount(accountIdOf(owner.account))
          yield* tell
          return owner.account
        }).pipe(
          Effect.tapError((error) => {
            const found = troubleOf(error, M.text("state.unreadable"))
            // It is nobody's any more, as far as Daive knows; offline, it still is.
            if (found.kind === "refused" || found.kind === "connection") account = null
            return noteTrouble(found, error)
          }),
        ),
      )

    // ——— The reads ———

    /** The instances open now. */
    const instances = new Map<string, Instance>()
    /** The next read of an instance asked here: `whole`, or only what a due one reads. */
    const wants = new Map<string, "whole" | "due">()
    /** The instances read at least once since the plugin started. */
    const readHere = new Set<string>()
    /** What the read under way of each instance found, until it is written. */
    const found = new Map<
      string,
      {
        readonly rows: ReadonlyMap<string, PageRow>
        /** The shape of its source, when it was read too. */
        readonly database: DatabaseInfo | null
        readonly text: string
        readonly step: number
      }
    >()
    /**
     * The instances whose last read joined a row another one holds, as it was then: what they gave
     * is written by the read asked since, and who waits for them waits for that one.
     */
    const joining = new Set<string>()
    /** How many reads of each instance ended, failed ones included. */
    const ends = new Map<string, number>()
    /** The rows so far, during the first read of a database. */
    const soFar = new Map<string, number>()
    /** The shape of each source as last read. */
    const shapes = new Map<string, { readonly info: DatabaseInfo; readonly at: number }>()
    /** Daive's own writes, by page: how many are under way, and when the last one ended. */
    const writes = new Map<string, { readonly active: number; readonly ended: number }>()
    /** Counts the starts of reads and the ends of writes, in their order. */
    let steps = 0

    const wholeLists = yield* Semaphore.make(1)
    const others = yield* Semaphore.make(AT_ONCE)

    const ended = (name: string) => {
      ends.set(name, (ends.get(name) ?? 0) + 1)
    }

    /**
     * One read of the instance `name`, for the account it was opened for. `missing`: what is said
     * when Notion no longer gives it.
     */
    const reading = (
      name: string,
      params: { readonly account: string | null },
      missing: () => Text,
      read: (notion: NotionConnection) => Effect.Effect<Batch, RemoteError | FilterRefused>,
    ): Effect.Effect<Batch, SourceFailed> => {
      const attempt: Effect.Effect<Batch, RemoteError | RemoteFailed | FilterRefused> = Effect.gen(
        function* () {
          found.delete(name)
          const notion = yield* connection.current
          const started = epoch
          const mine = accountIdOf(yield* identify(notion))
          // Another account's: this instance is closed, and one of its own opened, which starts over.
          if (mine !== params.account) {
            yield* Effect.forkIn(reconcile, scope)
            return yield* Effect.never
          }
          const batch = yield* read(notion)
          return epoch === started ? batch : yield* attempt
        },
      )
      return attempt.pipe(
        Effect.catch((error) =>
          Effect.gen(function* () {
            const why: Trouble =
              error._tag === "RemoteError"
                ? troubleOf(error, missing())
                : { kind: "failed", message: error.message }
            failures.set(name, why)
            soFar.delete(name)
            joining.delete(name)
            ended(name)
            if (error._tag === "RemoteError") yield* noteTrouble(why, error)
            yield* tell
            return yield* new SourceFailed({
              message: why.message,
              transport: why.kind === "limited" || why.kind === "unreachable",
              ...(why.kind === "limited" && error._tag === "RemoteError"
                ? { retryAfterMs: error.retryAfterMs ?? LIMITED_MS }
                : {}),
            })
          }),
        ),
      )
    }

    /** The shape of a source, read again after an hour; `null` when I cannot see it. */
    const shapeOf = (notion: NotionConnection, source: string) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const held = shapes.get(source)
        if (held !== undefined && now - held.at < CALMLY_MS) return held.info
        const info = yield* api.source(notion, source)
        shapes.set(source, { info, at: now })
        return info
      }).pipe(
        Effect.catchIf(
          (error) => kindOf(error) === "missing",
          () => Effect.succeed(null),
        ),
      )

    /** A page whole, as a row of its source: with the properties that what I follow of it reads. */
    const pageNow = (
      notion: NotionConnection,
      id: string,
      options: { readonly transcript?: boolean } = {},
    ) =>
      Effect.gen(function* () {
        // Alone first: of one that is gone, nothing else is asked.
        const given = yield* api.page(notion, id)
        const { source } = given
        const [text, comments, database] = yield* Effect.all(
          [
            api.markdown(notion, id, options),
            api.comments(notion, id),
            source === null ? Effect.succeed(null) : shapeOf(notion, source),
          ],
          { concurrency: "unbounded" },
        )
        const on = databases().map((one) => one.what)
        const only =
          source !== null && on.some((one) => one.source === source)
            ? propertiesOf(source, on)
            : undefined
        return { row: shapedBy(given, database, only), text: { ...text, comments }, database }
      })

    /**
     * The rows of a list, latest edit first: down to those older than `since`, `ROWS_AT_MOST` at
     * most. `whole`: none was older, these are all of them.
     */
    const listed = (
      notion: NotionConnection,
      question: {
        readonly source: DatabaseInfo
        readonly filter: unknown
        readonly properties: ReadonlyArray<string>
      },
      since: number | null,
      heard: (count: number) => Effect.Effect<void> = () => Effect.void,
    ) =>
      Effect.gen(function* () {
        const rows = new Map<string, PageRow>()
        let cursor: string | null = null
        let pages = 0
        do {
          const page: Effect.Success<ReturnType<NotionApi["rows"]>> = yield* api.rows(notion, {
            ...question,
            cursor,
          })
          pages += 1
          for (const row of page.rows) {
            if (since !== null && Date.parse(row.editedAt) < since) {
              return { rows, pages, whole: false, cut: false }
            }
            if (rows.size === ROWS_AT_MOST && !rows.has(row.id)) {
              return { rows, pages, whole: true, cut: true }
            }
            // One edited while the list was read may come twice: as it was first given.
            if (!rows.has(row.id)) rows.set(row.id, row)
          }
          yield* heard(rows.size)
          cursor = page.next
        } while (cursor !== null)
        return { rows, pages, whole: true, cut: false }
      })

    /** The question of a followed database, on what its source has now. */
    const questionOf = (params: FollowedParams, source: DatabaseInfo, filter: unknown) => ({
      source,
      filter,
      properties: params.properties.filter((id) => source.properties.some((one) => one.id === id)),
    })

    /** The whole list, with the view and the shape of the database read again. */
    const readWhole = (notion: NotionConnection, params: FollowedParams, context: ReadContext) =>
      wholeLists.withPermits(1)(
        Effect.gen(function* () {
          const name = nameOf(FOLLOWED, context.key)
          const now = yield* Clock.currentTimeMillis
          const source = yield* api.source(notion, params.source)
          shapes.set(source.id, { info: source, at: now })
          const { filter, carried } =
            params.view === null
              ? { filter: null, carried: "none" }
              : filterOfView(yield* api.view(notion, params.view))
          // More rows than the view shows would be shown to Claude, and I was never told.
          if (carried === "part" && !params.partly) {
            return yield* new FilterRefused({ message: M.text("state.filterGrew") })
          }
          const question = questionOf(params, source, filter)
          const list = yield* listed(notion, question, null, (count) =>
            context.first
              ? Effect.suspend(() => {
                  soFar.set(name, count)
                  return tell
                })
              : Effect.void,
          ).pipe(
            Effect.mapError((error) =>
              // The filter of the view is the one part of the question Notion may not take.
              filter !== null && error.status === 400
                ? new FilterRefused({ message: M.text("follow.refused.filter") })
                : error,
            ),
          )
          // A row edited while several pages were read went to the first one, already read.
          const moved =
            list.pages > 1
              ? (yield* listed(notion, question, now - CHANGES_MARGIN_MS)).rows
              : new Map<string, PageRow>()
          const rows = new Map([...list.rows, ...moved])
          for (const id of pastTheMost([...rows.values()], [])) rows.delete(id)
          found.set(name, { rows, database: source, text: "", step: 0 })
          return {
            full: true,
            rows: {
              page: [...rows.values()].map(batchRowOf),
              database: [batchRowOf(source)],
              pass: [
                batchRowOfPass({
                  id: context.key,
                  through: now,
                  wholeAt: now,
                  cut: list.cut,
                  filter,
                }),
              ],
            },
          } satisfies Batch
        }),
      )

    /** What changed since the last read; `null` when only the whole list can tell. */
    const readChanges = (notion: NotionConnection, params: FollowedParams, context: ReadContext) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const pass = (yield* context.known("pass")).map(passRowOf)[0] ?? null
        const source = (yield* context.known("database")).map(databaseRowOf)[0] ?? null
        if (pass === null || source === null) return null
        const otherAt = (yield* store.rows({ kind: "pass" }))
          .map(passRowOf)
          .flatMap((one) => (one === null || one.id === context.key ? [] : [one.wholeAt]))
          .reduce<number | null>((latest, at) => Math.max(latest ?? at, at), null)
        if (isWholeDue({ wholeAt: pass.wholeAt, otherAt, databases: databases().length, now })) {
          return null
        }
        const list = yield* others
          .withPermits(1)(
            listed(
              notion,
              questionOf(params, source, pass.filter),
              Math.min(pass.through, now) - CHANGES_MARGIN_MS,
            ),
          )
          .pipe(
            // A property or a view that is another now: its shape is read again.
            Effect.catchIf(
              (error) => error.status === 400,
              () => Effect.succeed(null),
            ),
          )
        if (list === null || list.cut) return null
        const name = nameOf(FOLLOWED, context.key)
        found.set(name, { rows: list.rows, database: null, text: "", step: 0 })
        const held = (yield* context.known(PAGE)).map(pageRowOf).filter((row) => row !== null)
        const left = list.whole
          ? held.filter(({ id }) => !list.rows.has(id)).map(({ id }) => id)
          : pastTheMost(held, [...list.rows.values()])
        return {
          full: false,
          rows: {
            page: [...list.rows.values()].filter(({ id }) => !left.includes(id)).map(batchRowOf),
            pass: [
              batchRowOfPass({
                ...pass,
                through: now,
                cut: !list.whole && (pass.cut || left.length > 0),
              }),
            ],
          },
          gone: { page: left },
        } satisfies Batch
      })

    const readFollowed = (params: FollowedParams, context: ReadContext) => {
      const name = nameOf(FOLLOWED, context.key)
      const asked = wants.get(name) ?? (context.asked ? "whole" : "due")
      wants.delete(name)
      return reading(
        name,
        params,
        () => M.text("state.gone", { name: follows.byId(context.key)?.name ?? "Notion" }),
        (notion) =>
          Effect.gen(function* () {
            const changes =
              context.first || asked === "whole"
                ? null
                : yield* readChanges(notion, params, context)
            return changes ?? (yield* readWhole(notion, params, context))
          }),
      )
    }

    const readOpened = (params: OpenedParams, context: ReadContext) => {
      const name = nameOf(OPENED, context.key)
      const asked = wants.get(name) ?? (context.asked ? "whole" : "due")
      wants.delete(name)
      return reading(
        name,
        params,
        () => M.text("state.notFound"),
        (notion) =>
          others.withPermits(1)(
            Effect.gen(function* () {
              const now = yield* Clock.currentTimeMillis
              const [held] = yield* context.known("text")
              const age = held === undefined ? CALMLY_MS : now - held.fetchedAt
              // Read not long before the plugin started, and nobody waits for it: a restart does
              // not read every page again at once.
              if (
                asked === "due" &&
                !readHere.has(name) &&
                (instances.get(name)?.everyMs ?? CALMLY_MS) > CLOSELY_MS &&
                age >= 0 &&
                age < CALMLY_MS
              ) {
                failures.delete(name)
                return NOTHING
              }
              const step = ++steps
              const { row, text, database } = yield* pageNow(notion, params.page)
              found.set(name, {
                rows: new Map([[row.id, row]]),
                database,
                text: text.markdown,
                step,
              })
              return {
                full: true,
                rows: {
                  page: [batchRowOf(row)],
                  text: [batchRowOf({ id: params.page, ...text })],
                  database: database === null ? [] : [batchRowOf(database)],
                },
              } satisfies Batch
            }),
          ),
      )
    }

    /** What a read that was written means here: nothing fails any more, and what it found. */
    const written = <P>(applied: Applied<P>) =>
      Effect.gen(function* () {
        const name = nameOf(applied.source, applied.key)
        const read = found.get(name)
        found.delete(name)
        soFar.delete(name)
        if (read !== undefined) {
          readHere.add(name)
          failures.delete(name)
          trouble = null
          // An instance joins a row another one holds as it is: one that Notion gave otherwise is
          // read once more, and written then. Whole: what changed last may not have it.
          const old =
            (applied.kinds.page?.added ?? []).some((row) => {
              const given = read.rows.get(String(row.id))
              return given !== undefined && !isDeepStrictEqual(pageRowOf(row), given)
            }) ||
            (applied.kinds.database?.added ?? []).some(
              (row) =>
                read.database?.id === row.id &&
                !isDeepStrictEqual(databaseRowOf(row), read.database),
            )
          if (old) {
            joining.add(name)
            yield* readSoon(applied.source, applied.key, "whole")
          } else {
            joining.delete(name)
            ended(name)
          }
        }
        yield* copyChanged
        return read ?? null
      })

    const followed: DataSourceHandle<FollowedParams> = yield* store.source<FollowedParams>(
      FOLLOWED,
      { read: readFollowed, applied: (applied) => Effect.asVoid(written(applied)) },
    )
    const opened: DataSourceHandle<OpenedParams> = yield* store.source<OpenedParams>(OPENED, {
      read: readOpened,
      applied: (applied) =>
        Effect.gen(function* () {
          const read = yield* written(applied)
          const row = read?.rows.get(applied.key)
          if (read === null || row === undefined) return
          const write = writes.get(applied.key)
          if (write !== undefined) {
            // What it read may be Daive's own write, not told to the drift yet: the next one says.
            if (write.active > 0 || write.ended > read.step) return
            writes.delete(applied.key)
          }
          // By the same properties as what a session was given, or its status would seem to move.
          const by = [follows.all(), row.source, shownBy(row.id)] as const
          const { title, status } = pageOf(row, useOfPage(...by))
          yield* drifts.seen(applied.key, {
            title,
            status,
            statusOf: statusOf(...by),
            text: read.text,
          })
        }),
    })

    /** Reads an instance again without waiting: whole, or as when it is due. */
    const readSoon = (source: string, key: string, how: "whole" | "due"): Effect.Effect<void> =>
      Effect.suspend(() => {
        wants.set(nameOf(source, key), how)
        return Effect.asVoid(
          Effect.forkIn(source === FOLLOWED ? followed.refresh(key) : opened.refresh(key), scope),
        )
      })

    // ——— What is read ———

    /** The pages on screen, or read now for someone: how many times each. */
    const pinned = new Map<string, number>()
    /** The pages my spaces follow. */
    let kept: ReadonlyArray<string> = []
    const lock = yield* Semaphore.make(1)

    const paramsOf = ({ what }: DatabaseFollow): FollowedParams => ({
      account: follows.account(),
      source: what.source,
      view: what.view,
      partly: what.partly === true,
      properties: propertiesOf(
        what.source,
        databases().map((one) => one.what),
      ),
    })

    /** Every instance there should be, with how to open it. */
    const wanted = (pollEveryMs: number): ReadonlyMap<string, Wanted> => {
      const all = new Map<string, Wanted>()
      for (const follow of databases()) {
        const params = paramsOf(follow)
        all.set(nameOf(FOLLOWED, follow.id), {
          params: JSON.stringify(params),
          everyMs: pollEveryMs,
          open: followed.open(follow.id, params, { everyMs: pollEveryMs }),
        })
      }
      // What I took back, or whose day is over, is read for nobody but me, on screen.
      const watched = new Set([...drifts.watched()].filter(shown.has))
      const pages = pagesToRead({
        onScreen: [...pinned.keys()].toReversed(),
        followed: follows.all().flatMap(({ what }) => (what._tag === "Page" ? [what.page] : [])),
        watched,
        opened: shown.opened().map(({ page }) => page),
        // The list of its database reads it already.
        kept: kept.filter((id) => shown.has(id) && shown.why(id)?._tag !== "Followed"),
      })
      for (const page of pages) {
        const params: OpenedParams = { account: follows.account(), page }
        const everyMs = pinned.has(page) || watched.has(page) ? CLOSELY_MS : CALMLY_MS
        all.set(nameOf(OPENED, page), {
          params: JSON.stringify(params),
          everyMs,
          open: opened.open(page, params, { everyMs }),
        })
      }
      return all
    }

    /** Opens what should be read, closes the rest. */
    const reconcile: Effect.Effect<void> = lock.withPermits(1)(
      Effect.gen(function* () {
        const configured = (yield* connection.optional) !== null
        const { pollEverySeconds } = yield* Effect.provideService(
          readSettings,
          PluginSettings,
          settings,
        )
        const next = wanted(pollEverySeconds * 1000)
        let changed = false
        // All that changed is closed before any is opened: what one still held of a row would
        // otherwise be joined as it was by the first read of another.
        for (const [name, { params }] of [...instances]) {
          if (next.get(name)?.params === params) continue
          changed = true
          instances.delete(name)
          for (const held of [failures, found, soFar, wants, readHere, joining]) held.delete(name)
          const at = name.indexOf(":")
          const key = name.slice(at + 1)
          yield* name.slice(0, at) === FOLLOWED ? followed.close(key) : opened.close(key)
        }
        for (const [name, { params, everyMs, open }] of configured ? next : []) {
          const before = instances.get(name)
          if (before?.everyMs === everyMs) continue
          instances.set(name, { params, everyMs })
          yield* open
          if (before === undefined) changed = true
          // Not read since the plugin started: how old it is, the store's cadence does not know.
          else if (everyMs === CLOSELY_MS && !readHere.has(name) && name.startsWith(OPENED)) {
            yield* readSoon(OPENED, name.slice(OPENED.length + 1), "whole")
          }
        }
        if (changed) yield* copyChanged
      }),
    )

    /** Asks who the token is when no read does: nothing is followed nor opened yet. */
    const introduce = Effect.gen(function* () {
      if (identified || instances.size > 0) return
      const notion = yield* connection.optional
      if (notion !== null) yield* Effect.ignore(identify(notion))
    })

    yield* Stream.merge(
      Stream.map(followed.statuses, (all) => [FOLLOWED, all] as const),
      Stream.map(opened.statuses, (all) => [OPENED, all] as const),
    ).pipe(
      Stream.runForEach(([source, all]) => {
        statuses = new Map([
          ...[...statuses].filter(([name]) => !name.startsWith(`${source}:`)),
          ...all.map((one) => [nameOf(source, one.key), one] as const),
        ])
        return tell
      }),
      Effect.forkScoped,
    )

    yield* reconcile
    yield* Stream.mergeAll([follows.changes, shown.changes, drifts.changes], {
      concurrency: "unbounded",
    }).pipe(
      Stream.runForEach(() => reconcile),
      Effect.forkScoped,
    )
    // Another token, or the vault open: who it is first, then what it reads.
    yield* connection.changes.pipe(
      Stream.runForEach(() =>
        Effect.gen(function* () {
          epoch += 1
          identified = false
          shapes.clear()
          const before = new Map(instances)
          yield* reconcile
          for (const [name, { params }] of [...instances]) {
            // One opened just now is read at once.
            if (before.get(name)?.params !== params) continue
            const at = name.indexOf(":")
            yield* readSoon(name.slice(0, at), name.slice(at + 1), "due")
          }
          yield* Effect.forkIn(introduce, scope)
          yield* tell
        }),
      ),
      Effect.forkScoped,
    )
    yield* introduce.pipe(Effect.repeat(Schedule.spaced("1 minute")), Effect.forkScoped)

    // ——— What the copy holds ———

    const database = Effect.fn("notion.Sources.database")(function* (source: string) {
      const row = yield* store.get("database", source)
      return Option.isSome(row) ? databaseRowOf(row.value) : null
    })

    /** The followed thing the page `id` is shown by, the first when there are several. */
    const shownBy = (id: string): Follow | null => {
      const why = shown.why(id)
      return why?._tag === "Followed" ? follows.byId(why.follow) : null
    }

    const heldOf = (row: PageRow, follow: Follow | null, info: DatabaseInfo | null): HeldPage => ({
      page: pageOf(row, useOfPage(follows.all(), row.source, follow)),
      follow,
      database: info,
      locked: row.locked,
    })

    const held = Effect.fn("notion.Sources.held")(function* (id: string) {
      const found = yield* store.get(PAGE, id)
      const row = Option.isSome(found) ? pageRowOf(found.value) : null
      if (row === null) return null
      return heldOf(row, shownBy(id), row.source === null ? null : yield* database(row.source))
    })

    const text = Effect.fn("notion.Sources.text")(function* (id: string) {
      const row = yield* store.get("text", id)
      return Option.isSome(row) ? textRowOf(row.value) : null
    })

    /** The rows of each followed database, as last asked for: kept until the copy changes. */
    const lists = new Map<
      string,
      { readonly copy: number; readonly follow: Follow; readonly rows: ReadonlyArray<HeldPage> }
    >()
    const rows = Effect.fn("notion.Sources.rows")(function* (id: string) {
      const follow = follows.byId(id)
      if (follow === null || !isDatabase(follow)) return []
      // The rows held are those of the view I followed before.
      if (instances.get(nameOf(FOLLOWED, id))?.params !== JSON.stringify(paramsOf(follow)))
        return []
      const now = yield* SubscriptionRef.get(copy)
      const before = lists.get(id)
      if (before?.copy === now && before.follow === follow) return before.rows
      const info = yield* database(follow.what.source)
      const read = (yield* store.rows({ kind: PAGE, source: { name: FOLLOWED, key: id } }))
        .map(pageRowOf)
        .filter((row) => row !== null)
        .toSorted((a, b) => b.editedAt.localeCompare(a.editedAt))
        .map((row) => heldOf(row, follow, info))
      for (const one of [...lists.keys()]) if (follows.byId(one) === null) lists.delete(one)
      lists.set(id, { copy: now, follow, rows: read })
      return read
    })

    const people = Effect.gen(function* () {
      const named = new Map<string, string>()
      const name = (person: Person) => {
        if (person.name !== "" && !named.has(person.id)) named.set(person.id, person.name)
      }
      if (account !== null) name(account.user)
      for (const found of yield* store.rows({ kind: PAGE })) {
        for (const value of Object.values(pageRowOf(found)?.properties ?? {})) {
          if (value._tag === "People") value.people.forEach(name)
        }
      }
      for (const found of yield* store.rows({ kind: "text" })) {
        for (const { author, authorId } of textRowOf(found)?.comments ?? []) {
          if (authorId !== null) name({ id: authorId, name: author })
        }
      }
      return [...named].map(([id, name]): Person => ({ id, name }))
    }).pipe(Effect.withSpan("notion.Sources.people"))

    const failureOf = (id: string): ReadFailure | null => {
      const name = nameOf(OPENED, id)
      const why = failures.get(name)
      return why === undefined ? null : { ...why, nextAt: retryOf(statuses.get(name)) }
    }

    const states = Effect.gen(function* () {
      return yield* Effect.forEach(follows.all(), (follow) =>
        Effect.gen(function* () {
          const { id, what } = follow
          const name = what._tag === "Page" ? nameOf(OPENED, what.page) : nameOf(FOLLOWED, id)
          const status = statuses.get(name)
          const why = failures.get(name)
          const readAt = status?.readAt ?? null
          const failure = why === undefined ? null : { ...why, nextAt: retryOf(statuses.get(name)) }
          const common = {
            follow,
            reading: instances.has(name) && readAt === null && failure === null,
            readAt,
            failure,
          }
          if (what._tag === "Page") {
            const page = yield* held(what.page)
            return {
              ...common,
              database: null,
              icon: page?.page.icon ?? null,
              rows: page === null ? 0 : 1,
              cut: false,
              gone: [],
            } satisfies FollowState
          }
          const info = yield* database(what.source)
          const pass = yield* store.get("pass", id)
          return {
            ...common,
            database: info,
            icon: null,
            rows: soFar.get(name) ?? status?.rows ?? 0,
            cut: (Option.isSome(pass) ? passRowOf(pass.value) : null)?.cut ?? false,
            gone: info === null ? [] : goneOf(info.properties, what.use),
          } satisfies FollowState
        }),
      )
    }).pipe(Effect.withSpan("notion.Sources.states"))

    const publishedNow = Effect.gen(function* () {
      const all = new Map<string, HeldPage>()
      const put = (page: HeldPage) => {
        if (!all.has(page.page.id)) all.set(page.page.id, page)
      }
      const mine = shown.opened().map(({ page }) => page)
      const isMine = new Set(mine)
      for (const { id } of databases()) {
        ;(yield* rows(id))
          .filter(({ page }) => page.group !== "done" || isMine.has(page.id))
          .slice(0, PAGES_AT_MOST)
          .forEach(put)
      }
      const alone = follows.all().flatMap(({ what }) => (what._tag === "Page" ? [what.page] : []))
      for (const id of [...alone, ...mine, ...kept.filter(shown.has)]) {
        if (all.has(id)) continue
        const page = yield* held(id)
        if (page !== null) put(page)
      }
      return [...all.values()]
    })

    // ——— What others ask for ———

    const pin = (id: string): Effect.Effect<void, never, Scope.Scope> =>
      Effect.acquireRelease(
        Effect.suspend(() => {
          const times = pinned.get(id) ?? 0
          // The last one asked for is the last of the map.
          pinned.delete(id)
          pinned.set(id, times + 1)
          return reconcile
        }),
        () =>
          Effect.sleep(LINGER).pipe(
            Effect.andThen(
              Effect.suspend(() => {
                const left = (pinned.get(id) ?? 1) - 1
                if (left > 0) pinned.set(id, left)
                else pinned.delete(id)
                return reconcile
              }),
            ),
            Effect.forkIn(scope),
          ),
      )

    const refusedOf = (error: RemoteError | RemoteFailed) =>
      new Refused({
        message:
          error._tag === "RemoteError"
            ? troubleOf(error, M.text("state.notFound")).message
            : error.message,
      })
    /** The connection, for the account the copy is of. */
    const connected = Effect.gen(function* () {
      const notion = yield* connection.current
      yield* identify(notion)
      return notion
    }).pipe(Effect.mapError(refusedOf))

    const read = Effect.fn("notion.Sources.read")(function* (id: string) {
      const name = nameOf(OPENED, id)
      yield* connected
      const wasOpen = instances.has(name)
      const before = ends.get(name) ?? 0
      yield* pin(id)
      const readAgain = Effect.andThen(
        // Opened just now, it is read at once.
        wasOpen ? opened.refresh(id) : Effect.void,
        SubscriptionRef.changes(version).pipe(
          Stream.filter(() => !joining.has(name) && (wasOpen || (ends.get(name) ?? 0) > before)),
          Stream.take(1),
          Stream.runDrain,
        ),
      )
      yield* readAgain.pipe(
        Effect.timeoutOrElse({
          duration: FIRST_READ,
          orElse: () => Effect.fail(new Refused({ message: M.text("state.offlineNever") })),
        }),
      )
      const why = failures.get(name)
      if (why !== undefined) return yield* new Refused({ message: why.message })
    }, Effect.scoped)

    const live = Effect.fn("notion.Sources.live")(function* (
      id: string,
      options: { readonly transcript?: boolean } = {},
    ) {
      const notion = yield* connected
      const { row, text, database } = yield* pageNow(notion, id, options).pipe(
        Effect.mapError(refusedOf),
      )
      return {
        held: heldOf(row, null, database),
        text: { ...text, readAt: yield* Clock.currentTimeMillis },
      }
    })

    const changed = Effect.fn("notion.Sources.changed")(function* (source: string) {
      for (const { id, what } of databases()) {
        if (what.source === source) yield* readSoon(FOLLOWED, id, "due")
      }
    })

    const keep = Effect.fn("notion.Sources.keep")(function* (ids: ReadonlyArray<string>) {
      const next = [...new Set(ids)].toSorted()
      if (isDeepStrictEqual(next, kept)) return
      kept = next
      yield* reconcile
      yield* copyChanged
    })

    const writing: Sources["writing"] = (id, write) =>
      Effect.acquireUseRelease(
        Effect.sync(() => {
          const now = writes.get(id)
          writes.set(id, { active: (now?.active ?? 0) + 1, ended: now?.ended ?? 0 })
        }),
        () => opened.writing(PAGE, id, write),
        () =>
          Effect.sync(() => {
            writes.set(id, { active: (writes.get(id)?.active ?? 1) - 1, ended: ++steps })
          }),
      )

    return {
      account: () => account,
      failure: () => {
        if (trouble === null) return null
        const { kind, message, nextAt } = trouble
        const planned = [...statuses.values()].map(retryOf).filter((at) => at !== null)
        return { kind, message, nextAt: planned.length === 0 ? nextAt : Math.min(...planned) }
      },
      states,
      held,
      text,
      failureOf,
      rows,
      database,
      people,
      published: Stream.concat(
        Stream.fromEffect(publishedNow),
        Stream.mergeAll(
          [
            Stream.map(SubscriptionRef.changes(copy), () => undefined),
            follows.changes,
            shown.changes,
          ],
          { concurrency: "unbounded" },
        ).pipe(
          Stream.debounce("50 millis"),
          Stream.mapEffect(() => publishedNow),
        ),
      ).pipe(Stream.changesWith((a, b) => isDeepStrictEqual(a, b))),
      read,
      live,
      changed,
      onScreen: pin,
      keep,
      writing,
      changes: Stream.map(SubscriptionRef.changes(version), () => undefined),
    }
  })
