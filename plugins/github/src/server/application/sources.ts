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
import { GitHubMessages } from "../../messages.ts"
import type { Discussion, SyncCut } from "../../shared/model.ts"
import { GitHubPlugin } from "../../shared/plugin.ts"
import {
  issueRoute,
  originOf,
  parseReference,
  pullRequestRoute,
  type Reference,
  referenceOf,
  sameRepository,
} from "../../shared/reference.ts"
import { SYNCED_KEY } from "../../shared/store.ts"
import type { Connection as GitHubConnection } from "../adapters/github.ts"
import { type Reply, repliesOf } from "../domain/activity.ts"
import {
  type Baseline,
  type BaselineItem,
  baselineItemOf,
  type Change,
  changesBetween,
  type Departure,
  type IssueChange,
  issueChanges,
} from "../domain/baseline.ts"
import { canKeep, glimpseOf, isGoing } from "../domain/freshness.ts"
import type { IssueRead, PullRequestRead, ReadAs } from "../domain/read.ts"
import {
  batchOf,
  discussionOf,
  type IssueRow,
  issueRowOf,
  issueRowOfRead,
  type PullRequestEntry,
  type PullRequestRow,
  pullRequestRowOf,
  pullRequestRowOfRead,
} from "../domain/rows.ts"
import type { Pace } from "./pace.ts"
import type { Known, Reader } from "./reader.ts"
import { readSettings } from "./settings.ts"

/**
 * The plugin's data sources and their instances: what of GitHub the store reads, and what a read
 * that changed something tells (an event in the journal, a notification).
 *
 * - `synced` and `issues` (`SYNCED_KEY`): the open pull requests, and the open issues, the searches
 *   of the settings find; GitHub decides what each finds. They hold too what my spaces follow
 *   (`ask`): whole repositories, and some one by one, whoever wrote them.
 * - `opened`, by reference: a pull request or an issue whose page I read and that no copy holds;
 *   closed once one does, or once its page has not been read for a day. `OPENED_MAX` at most: the
 *   one read the longest ago is closed for a new one.
 *
 * A search says little of each pull request: one is read whole when that moved, or now and then
 * (`freshness.ts`). What a read tells is decided by how each stands to me, never by the search that
 * brought it. What GitHub refused to the token has not left: a copy that got refusals keeps the rows
 * it no longer finds.
 */

export interface SyncedParams {
  readonly origin: string
  /** The searches: another list is another instance, read first again. */
  readonly queries: ReadonlyArray<string>
}
export interface OpenedParams extends Reference {
  readonly origin: string
}

/** What my spaces follow of one kind, beside the searches. */
export interface Asked {
  /** Repositories by their full name: everything open in each. */
  readonly repositories: ReadonlyArray<string>
  readonly items: ReadonlyArray<Reference>
}

/** What the last read of a copy did not get of what the searches find. */
export interface Missed {
  readonly cut: ReadonlyArray<SyncCut>
  readonly refused: number
}

export type SyncedKind = "pull_request" | "issue"

export interface Sources {
  readonly synced: DataSourceHandle<SyncedParams>
  readonly issues: DataSourceHandle<SyncedParams>
  readonly opened: DataSourceHandle<OpenedParams>
  /** My login, once a read said it. */
  readonly me: SubscriptionRef.SubscriptionRef<string | null>
  readonly missed: Readonly<Record<SyncedKind, SubscriptionRef.SubscriptionRef<Missed>>>
  /**
   * Keeps what `ref` names read while its page is: opens its instance of `opened` unless a copy
   * holds it. Called once it was read, never for a reference to nothing.
   */
  readonly follow: (ref: Reference) => Effect.Effect<void>
  /** What the copy of `kind` holds too from now on; read again when it asks for more. */
  readonly ask: (kind: SyncedKind, asked: Asked) => Effect.Effect<void>
  /** Reads every open instance again now, as asked. */
  readonly refresh: Effect.Effect<void>
}

/** How long something opened by its reference stays read once its page is no longer read. */
const OPENED_FOR = Duration.days(1)

/** How many are read at most. */
export const OPENED_MAX = 50

/**
 * How often what no search gives is read again, each whole: a page I look at reads what moves
 * itself. A few points of GitHub's hour each time.
 */
export const FOLLOWED_MS = 5 * 60_000

/** How many whole reads leave at once: GitHub asks for few. */
const CONCURRENCY = 3

const NOTHING_MISSED: Missed = { cut: [], refused: 0 }
const NOTHING_ASKED: Asked = { repositories: [], items: [] }

const instanceOf = (source: string, key: string) => `${source}:${key}`

/** `queries`, then one search per repository followed whole. */
const searchesOf = (queries: ReadonlyArray<string>, asked: Asked): ReadonlyArray<string> => [
  ...queries.filter((query) => query.trim() !== ""),
  ...asked.repositories.map((repository) => `repo:${repository}`),
]

export const makeSources = (input: {
  readonly reader: Reader
  readonly pace: Pace
  readonly connection: Connection<GitHubConnection>
}): Effect.Effect<Sources, never, Store | Journal | Notifications | PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    const { reader, pace, connection } = input
    const store = yield* Store
    const journal = yield* Journal
    const notifications = yield* Notifications
    const services = yield* Effect.context<PluginSettings>()
    const scope = yield* Effect.scope

    // Who I am, as the rows say until a read says it again.
    const held =
      (yield* store.rows({ kind: "pull_request" }))
        .map(pullRequestRowOf)
        .find((row) => row !== null) ??
      (yield* store.rows({ kind: "issue" })).map(issueRowOf).find((row) => row !== null)
    const me = yield* SubscriptionRef.make<string | null>(held?.me ?? null)
    const missed = {
      pull_request: yield* SubscriptionRef.make(NOTHING_MISSED),
      issue: yield* SubscriptionRef.make(NOTHING_MISSED),
    }
    /** When each pull request or issue was last read whole, by id; one of before a restart: now. */
    const readAt = new Map<string, number>()
    /** The instances whose next write tells nothing: they were read by another account. */
    const silent = new Set<string>()
    const asked = { pull_request: NOTHING_ASKED, issue: NOTHING_ASKED }
    /** What was opened by its reference, with when its page was last read. */
    const opened = new Map<string, Reference & { readonly at: number }>()

    const failed = (error: RemoteError | RemoteFailed): SourceFailed =>
      error._tag === "RemoteError"
        ? connection.sourceFailedOf(error)
        : new SourceFailed({ message: error.message, transport: false })

    const lastReadAt = (id: string, now: number) => {
      const at = readAt.get(id) ?? now
      readAt.set(id, at)
      return at
    }

    /** The rows of `kind` an instance holds, decoded, by id. */
    const knownOf = <R extends { readonly me: string }>(
      context: ReadContext,
      kind: SyncedKind,
      decode: (row: Row) => R | null,
    ) =>
      context.known(kind).pipe(
        Effect.map((rows) => {
          const byId = new Map<string, R>()
          for (const row of rows) {
            const decoded = decode(row)
            if (decoded !== null) byId.set(String(row.id), decoded)
          }
          return byId
        }),
      )

    /** Who reads: my login, read again when I ask or while unknown. */
    const readAs = (github: GitHubConnection, context: ReadContext) =>
      Effect.gen(function* () {
        const { serviceAccounts } = yield* readSettings
        const known = yield* SubscriptionRef.get(me)
        const again = known === null || context.asked || context.first
        const login = again
          ? (yield* reader.user(github, context.asked ? "me" : "copy")).login
          : known
        if (again) yield* SubscriptionRef.set(me, login)
        return { me: login, serviceAccounts, origin: originOf(github.url) } satisfies ReadAs
      })

    const quietIfOther = (
      instance: string,
      rows: ReadonlyMap<string, { readonly me: string }>,
      login: string,
    ) => {
      if ([...rows.values()].some((row) => row.me !== login)) silent.add(instance)
    }

    const entryOf = (
      read: PullRequestRead,
      kept: { readonly me: string; readonly glimpse: string; readonly asksMe: boolean },
    ): PullRequestEntry => ({
      row: pullRequestRowOfRead(read, kept),
      discussions: read.discussions,
      checks: read.checks,
    })

    /** What the copy knows of a pull request that its own read does not say. */
    const knownFrom = (row: PullRequestRow | undefined, asksMe = row?.asksMe === true): Known => ({
      teamAsksMe: asksMe,
      before: row?.pullRequest ?? null,
    })

    // ——— The pull requests ———

    const readSynced = (params: SyncedParams, context: ReadContext) =>
      Effect.gen(function* () {
        const github = yield* connection.current
        const asker = context.asked ? "me" : "copy"
        const now = yield* Clock.currentTimeMillis
        const as = yield* readAs(github, context)
        const rows = yield* knownOf(context, "pull_request", pullRequestRowOf)
        quietIfOther(instanceOf("synced", context.key), rows, as.me)
        const following = asked.pull_request
        const found = yield* reader.searchPullRequests(
          github,
          asker,
          searchesOf(params.queries, following),
        )
        yield* SubscriptionRef.set(missed.pull_request, { cut: found.cut, refused: found.refused })

        const kept: Array<PullRequestRow> = []
        const toRead: Array<{ id: string; glimpse: string; asksMe: boolean }> = []
        for (const [id, raw] of found.glimpses) {
          const row = rows.get(id)
          const glimpse = glimpseOf(raw, row?.glimpse ?? null)
          const asksMe = found.asksMe.has(id)
          const keeps =
            row !== undefined &&
            row.me === as.me &&
            row.asksMe === asksMe &&
            canKeep({
              kept: {
                glimpse: row.glimpse,
                going: isGoing(row.pullRequest),
                at: lastReadAt(id, now),
              },
              glimpse,
              asked: context.asked,
              now,
            })
          if (keeps) kept.push(row)
          else toRead.push({ id, glimpse, asksMe })
        }
        const reads = yield* Effect.forEach(
          toRead,
          ({ id, glimpse, asksMe }) =>
            reader
              .byId(github, asker, id, as, () => knownFrom(rows.get(id), asksMe))
              .pipe(
                Effect.map((read) =>
                  read?._tag === "PullRequest"
                    ? [entryOf(read, { me: as.me, glimpse, asksMe })]
                    : [],
                ),
              ),
          { concurrency: CONCURRENCY },
        )

        // Those my spaces follow one by one, which no search gave: each read whole.
        const byReference = new Map(
          [...rows.values()].map((row) => [row.reference.toLowerCase(), row]),
        )
        const listed = new Set([
          ...kept.map((row) => row.reference.toLowerCase()),
          ...reads.flat().map(({ row }) => row.reference.toLowerCase()),
        ])
        const named = yield* Effect.forEach(
          following.items.filter((ref) => !listed.has(referenceOf(ref).toLowerCase())),
          (ref) =>
            Effect.gen(function* () {
              const row = byReference.get(referenceOf(ref).toLowerCase())
              if (
                row !== undefined &&
                row.me === as.me &&
                !context.asked &&
                now - lastReadAt(row.pullRequest.id, now) < FOLLOWED_MS
              ) {
                kept.push(row)
                return []
              }
              const read = yield* reader.byReference(github, asker, ref, as, () => knownFrom(row))
              return read?._tag === "PullRequest" && read.pullRequest.state === "open"
                ? [
                    entryOf(read, {
                      me: as.me,
                      glimpse: row?.glimpse ?? "",
                      asksMe: row?.asksMe === true,
                    }),
                  ]
                : []
            }),
          { concurrency: CONCURRENCY },
        )
        const entries = [...reads.flat(), ...named.flat()]
        for (const { row } of entries) readAt.set(row.pullRequest.id, now)

        // What GitHub refused has not left: what was held stays, as it was.
        const present = new Set(
          [...kept, ...entries.map(({ row }) => row)].map((row) => row.pullRequest.id),
        )
        if (found.refused > 0) {
          for (const [id, row] of rows) if (!present.has(id)) kept.push(row)
        }
        return batchOf({ pullRequests: entries, keptPullRequests: kept })
      }).pipe(Effect.provideContext(services), Effect.mapError(failed))

    const synced = yield* store.source<SyncedParams>("synced", {
      read: readSynced,
      applied: (applied) =>
        told(applied, { added: true, gone: true }).pipe(Effect.andThen(closeListed)),
    })

    // ——— The issues ———

    const readIssues = (params: SyncedParams, context: ReadContext) =>
      Effect.gen(function* () {
        const github = yield* connection.current
        const asker = context.asked ? "me" : "copy"
        const now = yield* Clock.currentTimeMillis
        const as = yield* readAs(github, context)
        const rows = yield* knownOf(context, "issue", issueRowOf)
        quietIfOther(instanceOf("issues", context.key), rows, as.me)
        const following = asked.issue
        const found = yield* reader.searchIssues(
          github,
          asker,
          searchesOf(params.queries, following),
          as.me,
        )
        yield* SubscriptionRef.set(missed.issue, { cut: found.cut, refused: found.refused })
        const read = found.issues.map((one) => issueRowOfRead(one, as.me))
        const kept: Array<IssueRow> = []
        const byReference = new Map(
          [...rows.values()].map((row) => [row.reference.toLowerCase(), row]),
        )
        const listed = new Set(read.map((row) => row.reference.toLowerCase()))
        const named = yield* Effect.forEach(
          following.items.filter((ref) => !listed.has(referenceOf(ref).toLowerCase())),
          (ref) =>
            Effect.gen(function* () {
              const row = byReference.get(referenceOf(ref).toLowerCase())
              if (
                row !== undefined &&
                row.me === as.me &&
                !context.asked &&
                now - lastReadAt(row.issue.id, now) < FOLLOWED_MS
              ) {
                kept.push(row)
                return []
              }
              const one = yield* reader.byReference(github, asker, ref, as, () => null)
              if (one?._tag !== "Issue" || one.issue.state !== "open") return []
              readAt.set(one.issue.id, now)
              return [issueRowOfRead(one, as.me)]
            }),
          { concurrency: CONCURRENCY },
        )
        const issues = [...read, ...named.flat()]
        const present = new Set([...issues, ...kept].map((row) => row.issue.id))
        if (found.refused > 0) {
          for (const [id, row] of rows) if (!present.has(id)) kept.push(row)
        }
        return batchOf({ issues, keptIssues: kept })
      }).pipe(Effect.provideContext(services), Effect.mapError(failed))

    const issues = yield* store.source<SyncedParams>("issues", {
      read: readIssues,
      applied: (applied) =>
        told(applied, { added: true, gone: true }).pipe(Effect.andThen(closeListed)),
    })

    // ——— What I opened by its reference ———

    const openedSource = yield* store.source<OpenedParams>("opened", {
      read: (params, context) =>
        Effect.gen(function* () {
          const github = yield* connection.current
          const as = yield* readAs(github, context)
          const pullRequests = yield* knownOf(context, "pull_request", pullRequestRowOf)
          const instance = instanceOf("opened", context.key)
          quietIfOther(instance, pullRequests, as.me)
          quietIfOther(instance, yield* knownOf(context, "issue", issueRowOf), as.me)
          const read = yield* reader
            .byReference(github, context.asked ? "me" : "copy", params, as, (id) =>
              knownFrom(pullRequests.get(id)),
            )
            .pipe(
              // Out of the token's reach: the instance holds nothing.
              Effect.catchIf(
                (error) => error.reason === "forbidden",
                () => Effect.succeed(null),
              ),
            )
          if (read === null) return batchOf({})
          if (read._tag === "Issue") return batchOf({ issues: [issueRowOfRead(read, as.me)] })
          // What the searches said, as the row holds it: this read does not know it, and the row's
          // next search must not find it moved.
          const stored = Option.match(yield* store.get("pull_request", read.pullRequest.id), {
            onNone: () => null,
            onSome: pullRequestRowOf,
          })
          readAt.set(read.pullRequest.id, yield* Clock.currentTimeMillis)
          return batchOf({
            pullRequests: [
              entryOf(read, {
                me: as.me,
                glimpse: stored?.glimpse ?? "",
                asksMe: stored?.asksMe ?? false,
              }),
            ],
          })
        }).pipe(Effect.provideContext(services), Effect.mapError(failed)),
      applied: (applied) => told(applied, { added: false, gone: false }),
    })

    // ——— What a read tells ———

    /**
     * Records the change, and tells it unless it was recorded already: two instances that see the
     * same occurrence give it the same key (`occurrenceOf`), and I am told once. A change of
     * Daive's own doing (`mine`: a review it posted) is recorded only.
     */
    const tell = (kind: SyncedKind, change: Change | IssueChange, row: Row, mine: boolean) =>
      Effect.gen(function* () {
        const event =
          kind === "pull_request"
            ? GitHubPlugin.events.pull_request.byName((change as Change).name)
            : GitHubPlugin.events.issue.byName((change as IssueChange).name)
        const recorded = yield* journal.append(event, {
          id: change.id,
          data: change.state,
          key: `${change.id}:${change.name}:${occurrenceOf(change, row)}`,
        })
        const title =
          kind === "pull_request" ? titleOf(change as Change) : issueTitleOf(change as IssueChange)
        const ref = parseReference(change.reference)
        if (!recorded || mine || title === null || ref === null) return
        yield* notifications
          .notify(event, {
            title,
            href: kind === "pull_request" ? pullRequestRoute(ref) : issueRoute(ref),
            key: `${change.id}:${change.name}`,
            id: change.id,
          })
          .pipe(
            Effect.catch((refused) =>
              Effect.logWarning("github: a notification was refused", refused.message),
            ),
          )
      })

    /** What became of a row that left a copy: asked of GitHub. */
    const departureOf = (id: string, login: string): Effect.Effect<Departure> =>
      Effect.gen(function* () {
        const github = yield* connection.optional
        if (github === null) return "unknown"
        const as: ReadAs = { me: login, serviceAccounts: [], origin: originOf(github.url) }
        const read = yield* reader.byId(github, "copy", id, as, () => null)
        if (read === null) return "unknown"
        return read._tag === "Issue" ? read.issue.state : read.pullRequest.state
      }).pipe(Effect.orElseSucceed(() => "unknown" as const))

    interface Telling {
      /** Rows new to the instance are news. */
      readonly added: boolean
      /** Rows that left the instance are. */
      readonly gone: boolean
    }

    /**
     * Tells what a write changed: the changes of rows that stayed, those that left, and for a copy
     * the new ones. Never for a first read, nor for one by another account than the rows'; what
     * Daive changed itself is recorded and told to nobody.
     */
    const told = (applied: Applied<unknown>, options: Telling): Effect.Effect<void> =>
      Effect.gen(function* () {
        const quiet = silent.delete(instanceOf(applied.source, applied.key))
        if (applied.first || quiet) return
        const { serviceAccounts } = yield* readSettings
        yield* tellPullRequests(applied, options, serviceAccounts)
        yield* tellIssues(applied, options, serviceAccounts)
      }).pipe(Effect.provideContext(services))

    const tellPullRequests = (
      applied: Applied<unknown>,
      options: Telling,
      serviceAccounts: ReadonlyArray<string>,
    ) =>
      Effect.gen(function* () {
        const changes = applied.kinds.pull_request
        if (changes === undefined) return
        const itemOf = (row: PullRequestRow) =>
          baselineItemOf(row.pullRequest, row.me, serviceAccounts)
        const before: Record<string, BaselineItem> = {}
        const after: Record<string, BaselineItem> = {}
        const departures: Record<string, Departure> = {}
        const replies: Record<string, ReadonlyArray<Reply>> = {}
        /** By id: the row a change is told from (after, or the last open one for a departure). */
        const found: Record<string, Row> = {}
        const threads = threadsByOwner(applied.kinds.thread)
        for (const pair of changes.changed) {
          const was = pullRequestRowOf(pair.before)
          const now = pullRequestRowOf(pair.after)
          if (was === null || now === null || was.me !== now.me) continue
          const id = String(pair.after.id)
          before[id] = itemOf(was)
          if (now.pullRequest.state === "open") {
            after[id] = itemOf(now)
            found[id] = pair.after
            replies[id] = repliesOf({ changed: threads.get(id) ?? [], me: now.me, serviceAccounts })
          } else if (was.pullRequest.state === "open") {
            departures[id] = now.pullRequest.state
            found[id] = pair.before
          }
        }
        if (options.added) {
          for (const row of changes.added) {
            const now = pullRequestRowOf(row)
            if (now?.pullRequest.state !== "open") continue
            after[String(row.id)] = itemOf(now)
            found[String(row.id)] = row
          }
        }
        if (options.gone) {
          for (const { row } of changes.gone) {
            const was = pullRequestRowOf(row)
            // One another instance wrote as merged or closed: that instance told it.
            if (was?.pullRequest.state !== "open" || was.pullRequest.role === "other") continue
            const id = String(row.id)
            before[id] = itemOf(was)
            departures[id] = yield* departureOf(id, was.me)
            found[id] = row
          }
        }
        const news = changesBetween(before as Baseline, after as Baseline, departures, replies)
        yield* Effect.forEach(
          news,
          (change) => {
            const row = found[change.id]
            return row === undefined
              ? Effect.void
              : tell("pull_request", change, row, applied.mine("pull_request", change.id))
          },
          { discard: true },
        )
      })

    const tellIssues = (
      applied: Applied<unknown>,
      options: Telling,
      serviceAccounts: ReadonlyArray<string>,
    ) =>
      Effect.gen(function* () {
        const changes = applied.kinds.issue
        if (changes === undefined) return
        const tellAll = (row: Row, news: ReadonlyArray<IssueChange>) =>
          Effect.forEach(
            news,
            (change) => tell("issue", change, row, applied.mine("issue", change.id)),
            { discard: true },
          )
        for (const { before, after } of changes.changed) {
          const was = issueRowOf(before)
          const now = issueRowOf(after)
          if (was === null || now === null || was.me !== now.me) continue
          yield* tellAll(after, issueChanges({ id: String(after.id), was, now, serviceAccounts }))
        }
        for (const row of options.added ? changes.added : []) {
          const now = issueRowOf(row)
          if (now === null) continue
          yield* tellAll(row, issueChanges({ id: String(row.id), was: null, now, serviceAccounts }))
        }
        for (const { row } of options.gone ? changes.gone : []) {
          const was = issueRowOf(row)
          if (was?.issue.state !== "open") continue
          const id = String(row.id)
          const departure = yield* departureOf(id, was.me)
          yield* tellAll(row, issueChanges({ id, was, now: null, departure, serviceAccounts }))
        }
      })

    // ——— The instances ———

    const lock = yield* Semaphore.make(1)

    /** Opens what the settings say, closes the rest. */
    const sync = Effect.gen(function* () {
      const github = yield* connection.optional
      const settings = yield* readSettings
      if (github === null) {
        yield* synced.close(SYNCED_KEY)
        yield* issues.close(SYNCED_KEY)
        yield* Effect.forEach(opened.keys(), (key) => openedSource.close(key), { discard: true })
        return
      }
      const origin = originOf(github.url)
      const options = { everyMs: settings.pollEverySeconds * 1000 }
      yield* synced.open(SYNCED_KEY, { origin, queries: settings.syncQueries }, options)
      yield* issues.open(SYNCED_KEY, { origin, queries: settings.issueQueries }, options)
      for (const [key, { repository, number }] of opened) {
        yield* openedSource.open(key, { origin, repository, number }, { everyMs: FOLLOWED_MS })
      }
    }).pipe(Effect.provideContext(services), lock.withPermits(1))

    const refresh = Effect.all([synced.refresh(), issues.refresh(), openedSource.refresh()], {
      concurrency: "unbounded",
      discard: true,
    })

    yield* sync
    // A setting or the token changed: open what they say now, and read again.
    yield* connection.changes.pipe(
      Stream.runForEach(() =>
        pace.forget.pipe(Effect.andThen(sync), Effect.andThen(Effect.forkScoped(refresh))),
      ),
      Effect.forkScoped,
    )

    // Closes what was opened by its reference and whose page was not read for a day.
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
     * Closes what was opened by its reference and a copy now holds: it reads it from now on. Each is
     * read once more first, apart from the copy's telling: the copy that just found the row joined
     * it as it was, and this last read writes and tells what changed.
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
        const where = { reference }
        const pulls = { name: "synced", key: SYNCED_KEY }
        if ((yield* store.count({ kind: "pull_request", source: pulls, where })) > 0) return true
        const others = { name: "issues", key: SYNCED_KEY }
        return (yield* store.count({ kind: "issue", source: others, where })) > 0
      })

    const follow: Sources["follow"] = (ref) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const key = referenceOf(ref)
        const held = opened.get(key)
        if (held !== undefined) {
          opened.set(key, { ...held, at: now })
          return
        }
        if (yield* isListed(key)) return
        const github = yield* connection.optional
        if (github === null) return
        // Room for one more: the one whose page was read the longest ago goes.
        while (opened.size >= OPENED_MAX) {
          const oldest = [...opened].reduce((a, b) => (b[1].at < a[1].at ? b : a))[0]
          opened.delete(oldest)
          yield* openedSource.close(oldest)
        }
        const { repository, number } = ref
        opened.set(key, { repository, number, at: now })
        yield* openedSource.open(
          key,
          { origin: originOf(github.url), repository, number },
          { everyMs: FOLLOWED_MS },
        )
      })

    const ask: Sources["ask"] = (kind, next) =>
      Effect.gen(function* () {
        const before = asked[kind]
        const more =
          next.repositories.some(
            (one) => !before.repositories.some((other) => sameRepository(one, other)),
          ) ||
          next.items.some(
            (one) => !before.items.some((other) => referenceOf(one) === referenceOf(other)),
          )
        asked[kind] = next
        // Less asked for: what goes leaves at the next read.
        if (more) {
          yield* Effect.forkIn((kind === "issue" ? issues : synced).refresh(), scope)
        }
      })

    return { synced, issues, opened: openedSource, me, missed, follow, ask, refresh }
  })

/** What the notice of a change says; `null` for one that is recorded only. */
const titleOf = ({ name, state, reference }: Change) => {
  const countOf = (field: string) => {
    const value = state[field]
    return typeof value === "number" ? value : 1
  }
  switch (name) {
    case "checksFinished":
      return null
    case "newThreads":
      return GitHubMessages.text("notice.newThreads.title", { reference, count: countOf("count") })
    case "threadReplied":
      return GitHubMessages.text("notice.threadReplied.title", {
        reference,
        count: countOf("count"),
        threads: countOf("threads"),
      })
    case "commitsPushed":
      return typeof state.commits === "number"
        ? GitHubMessages.text("notice.commitsPushed.titleCount", {
            reference,
            count: state.commits,
          })
        : GitHubMessages.text("notice.commitsPushed.title", { reference })
    default:
      return GitHubMessages.text(`notice.${name}.title`, { reference })
  }
}

const issueTitleOf = ({ name, state, reference }: IssueChange) => {
  switch (name) {
    case "changed":
      return null
    case "assigned":
      return GitHubMessages.text("notice.issueAssigned.title", { reference })
    case "commented":
      return GitHubMessages.text("notice.issueCommented.title", {
        reference,
        count: typeof state.count === "number" ? state.count : 1,
      })
    case "closed":
      return GitHubMessages.text("notice.issueClosed.title", { reference })
    case "reopened":
      return GitHubMessages.text("notice.issueReopened.title", { reference })
  }
}

/**
 * What names one occurrence of a change, so that two instances that see it give it the same key
 * and another occurrence of the same change gets another one. `row` is the row it was told from.
 *
 * - What the change says of itself (`Change.occurrence`): the newest reply, the head before and
 *   after, which every instance reads alike.
 * - To review, assigned, reopened: the row's `updatedAt`, which the gesture moves.
 * - Merged or closed: the `updatedAt` of the row while it was still open.
 * - The rest is told by the one read that wrote the change (the others find the row as it is):
 *   that write, by when it was made, besides `updatedAt`.
 */
export const occurrenceOf = (
  change: Pick<Change | IssueChange, "name" | "occurrence">,
  row: Row,
): string => {
  if (change.occurrence !== undefined) return change.occurrence
  const updatedAt = typeof row.data.updatedAt === "string" ? row.data.updatedAt : ""
  switch (change.name) {
    case "toReview":
    case "merged":
    case "closed":
    case "assigned":
    case "reopened":
      return updatedAt
    default:
      return `${updatedAt}:${row.fetchedAt}`
  }
}

/** The threads a write changed, held before and different now, by the pull request that owns them. */
const threadsByOwner = (changes: KindChanges | undefined) => {
  const changed = new Map<string, Array<{ before: Discussion; after: Discussion }>>()
  for (const pair of changes?.changed ?? []) {
    const owner = pair.after.data.pullRequest
    const before = discussionOf(pair.before)
    const after = discussionOf(pair.after)
    if (typeof owner !== "string" || before === null || after === null) continue
    changed.set(owner, [...(changed.get(owner) ?? []), { before, after }])
  }
  return changed
}

export type WholeRead = PullRequestRead | IssueRead
