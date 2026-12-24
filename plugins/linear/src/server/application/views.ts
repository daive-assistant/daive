import { literal, type ViewInfo } from "@daive/sdk/contracts"
import {
  type AuthoredFilesEnv,
  type Connection,
  Crafts,
  filterCraft,
  type GraphQLClient,
  makeNamedFilters,
  type NamedFilters,
  PluginSettings,
  type ReadContext,
  type Row,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import { Clock, Effect, Ref, type Scope, Semaphore, Stream, SubscriptionRef } from "effect"
import { LinearMessages as M } from "../../messages.ts"
import {
  ISSUE_FILTER,
  type IssueView,
  LIST_VIEWS,
  linearViewsOf,
  MAX_VIEWS,
  STAGE_IDS,
  type ViewParams,
  type ViewRow,
} from "../../shared/index.ts"
import type { LinearConnection } from "../adapters/graphql.ts"
import {
  type LinearRequest,
  ROWS_PAGE,
  ViewIssuesAnswer,
  viewIssuesQuery,
} from "../domain/queries.ts"
import { readSettings } from "./settings.ts"
import type { Pace } from "./sync.ts"

/**
 * My views of the issues, and the views of Linear they follow.
 *
 * A view is a name and a filter, one file each in the project's `linear/views/` (`<id>.json`, in
 * git): a teammate adds one without a conflict, its id comes from its name (`This cycle` is
 * `thisCycle`), `mine` and `all` are the fixed views'. A file that cannot be read is named on the
 * page and never written over; the others work.
 *
 * A view of Linear one of my views names (`linear_view:<id>`) is read by an instance of the source
 * `view`, one per Linear view: opened and closed as the files change (and while a list or the
 * editor's preview asks for one). Its first read, and one every hour, lists every issue the view
 * holds; the others ask Linear only about the issues of the copy that changed since.
 */

export type Views = NamedFilters

/** My views, files of `views/` among the plugin's authored ones. */
export const makeViews: Effect.Effect<Views, never, AuthoredFilesEnv> = makeNamedFilters({
  grammar: ISSUE_FILTER,
  folder: "views",
  authored: true,
  reserved: LIST_VIEWS,
  fallback: "view",
  max: MAX_VIEWS,
  refused: {
    name: M.text("views.refused.name"),
    missing: M.text("views.refused.missing"),
    tooMany: M.text("views.refused.tooMany", { max: MAX_VIEWS }),
  },
})

/** My views, given to Dave, which saves them as the editor of the list does. */
export const registerViewCraft = (views: Views) =>
  Effect.flatMap(Crafts, (crafts) =>
    crafts.register(
      filterCraft(views, {
        name: "view",
        description:
          "A list of Linear issues under a name, beside the fixed ones: those that pass some conditions.",
        grammar: ISSUE_FILTER,
        route: (id) => `/p/linear?view=${id}`,
      }),
    ),
  )

/** A view of mine as the page and the catalog know it. */
export const issueViewOf = (made: {
  readonly id: string
  readonly name: string
  readonly filter: string
}): IssueView => ({
  id: made.id,
  name: made.name,
  filter: made.filter,
})

/** The fixed view of the catalog: mine. Every stage. */
export const MINE_VIEW: ViewInfo = {
  id: "mine",
  label: M.text("view.mine"),
  stages: [...STAGE_IDS],
}

/** A view of mine as the catalog lists it: its name as I wrote it. */
export const viewInfoOf = (made: IssueView): ViewInfo => ({
  id: made.id,
  label: literal(made.name),
  stages: [...STAGE_IDS],
  custom: true,
})

/** An hour: a view of Linear is read whole again. */
const HOUR = 3_600_000

/** The most pages of one view read whole: 10,000 issues. */
const VIEW_PAGES = 40

/** A view's row as the store keeps it, or none. */
const viewRowOf = (row: Row | undefined): ViewRow | null => {
  if (row === undefined) return null
  const data = row.data as Partial<ViewRow> | null
  return data !== null &&
    Array.isArray(data.issues) &&
    typeof data.fullAt === "number" &&
    typeof data.readAt === "string"
    ? {
        issues: data.issues.filter((one) => typeof one === "string"),
        fullAt: data.fullAt,
        readAt: data.readAt,
      }
    : null
}

/** Which Linear views hold each issue, by issue id, as the rows of `view` say. */
export const membershipOf = (
  rows: ReadonlyArray<Row>,
): ReadonlyMap<string, ReadonlyArray<string>> => {
  const held = new Map<string, Array<string>>()
  for (const row of rows) {
    const view = viewRowOf(row)
    if (view === null) continue
    for (const issue of view.issues) {
      const views = held.get(issue)
      if (views === undefined) held.set(issue, [String(row.id)])
      else views.push(String(row.id))
    }
  }
  return held
}

export interface Following {
  /** Which Linear views hold each issue, now and on every change. */
  readonly membership: Stream.Stream<ReadonlyMap<string, ReadonlyArray<string>>>
  /** Now. */
  readonly current: () => ReadonlyMap<string, ReadonlyArray<string>>
  /** Follows `ids` while the scope is open (a list, a preview), besides those my views name. */
  readonly watch: (ids: ReadonlyArray<string>) => Effect.Effect<void, never, Scope.Scope>
}

export const makeFollowing = (input: {
  readonly graphql: GraphQLClient<LinearConnection>
  readonly connection: Connection<LinearConnection>
  readonly pace: Pace
  readonly views: Views
}): Effect.Effect<Following, never, Store | PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    const { graphql, connection, pace, views } = input
    const store = yield* Store
    const settings = yield* PluginSettings
    const withSettings = Effect.provideService(PluginSettings, settings)

    const ask = (c: LinearConnection, request: LinearRequest) =>
      graphql.query(c, request, ViewIssuesAnswer).pipe(Effect.mapError(connection.sourceFailedOf))

    /** The ids of the issues `view` holds: every one (`among` null), or those of `among`. */
    const listed = (c: LinearConnection, view: string, among: ReadonlyArray<string> | null) =>
      Effect.gen(function* () {
        const ids: Array<string> = []
        let after: string | null = null
        for (let page = 0; page < VIEW_PAGES; page++) {
          const answer: typeof ViewIssuesAnswer.Type = yield* ask(
            c,
            viewIssuesQuery(view, among, after),
          )
          const { nodes, pageInfo } = answer.customView.issues
          ids.push(...nodes.map((one) => one.id))
          if (!pageInfo.hasNextPage || pageInfo.endCursor === null) break
          after = pageInfo.endCursor
        }
        return ids
      })

    /** The latest change the copy holds, as Linear dates it: what a view's next read starts from. */
    const latestChange = Effect.map(store.rows({ kind: "issue" }), (rows) =>
      rows.reduce((latest, row) => {
        const at = (row.data as { readonly updatedAt?: unknown } | null)?.updatedAt
        return typeof at === "string" && at > latest ? at : latest
      }, ""),
    )

    const read = (params: ViewParams, context: ReadContext) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const paused = yield* SubscriptionRef.get(pace.pausedUntil)
        if (paused !== null && paused > now) {
          return yield* new SourceFailed({
            message: M.text("sync.limited", { at: paused }),
            transport: true,
          })
        }
        const c = yield* connection.current.pipe(
          Effect.mapError(({ message }) => new SourceFailed({ message, transport: false })),
        )
        const known = viewRowOf((yield* context.known("view"))[0])
        const readAt = yield* latestChange
        // First, and every hour: the whole view.
        if (known === null || now - known.fullAt >= HOUR) {
          const issues = yield* listed(c, params.id, null)
          const row: ViewRow = { issues, fullAt: now, readAt }
          return { full: true, rows: { view: [{ id: params.id, data: { ...row } }] } }
        }
        // Otherwise only the issues of the copy that changed since the last read.
        const changed = (yield* store.rows({ kind: "issue" }))
          .filter((row) => {
            const at = (row.data as { readonly updatedAt?: unknown } | null)?.updatedAt
            return typeof at === "string" && at > known.readAt
          })
          .map((row) => String(row.id))
        if (changed.length === 0) {
          return { full: true, rows: { view: [{ id: params.id, data: { ...known } }] } }
        }
        const kept = new Set<string>()
        for (let at = 0; at < changed.length; at += ROWS_PAGE) {
          for (const id of yield* listed(c, params.id, changed.slice(at, at + ROWS_PAGE)))
            kept.add(id)
        }
        const asked = new Set(changed)
        const issues = [...known.issues.filter((id) => !asked.has(id)), ...kept]
        const row: ViewRow = { issues, fullAt: known.fullAt, readAt }
        return { full: true, rows: { view: [{ id: params.id, data: { ...row } }] } }
      })

    const source = yield* store.source<ViewParams>("view", { read })

    // The Linear views a list or a preview follows now, counted: one stays open while one asks.
    const watched = yield* Ref.make<ReadonlyMap<string, number>>(new Map())
    const open = yield* Ref.make<ReadonlySet<string>>(new Set())
    const lock = yield* Semaphore.make(1)

    /** Opens the instances of the Linear views now followed, closes the others. */
    const reconcile = Effect.gen(function* () {
      const c = yield* connection.optional
      const asked = yield* Ref.get(watched)
      const wanted = new Set<string>(
        c === null
          ? []
          : [...views.current().flatMap((one) => linearViewsOf(one.filter)), ...asked.keys()],
      )
      const was = yield* Ref.get(open)
      const { pollEverySeconds } = yield* withSettings(readSettings)
      for (const id of wanted) {
        if (!was.has(id)) yield* source.open(id, { id }, { everyMs: pollEverySeconds * 1000 })
      }
      for (const id of was) if (!wanted.has(id)) yield* source.close(id)
      yield* Ref.set(open, wanted)
    }).pipe(lock.withPermits(1))

    yield* Stream.mergeAll(
      [
        Stream.map(views.changes, () => undefined),
        connection.changes,
        Stream.map(settings.changes, () => undefined),
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Stream.runForEach(() => reconcile),
      Effect.forkScoped,
    )

    const counted = (ids: ReadonlyArray<string>, by: number) =>
      Ref.update(watched, (held) => {
        const next = new Map(held)
        for (const id of ids) {
          const n = (next.get(id) ?? 0) + by
          if (n <= 0) next.delete(id)
          else next.set(id, n)
        }
        return next
      })

    let now: ReadonlyMap<string, ReadonlyArray<string>> = membershipOf(
      yield* store.rows({ kind: "view" }),
    )
    const membership = store.watch({ kind: "view" }).pipe(
      Stream.map(membershipOf),
      Stream.tap((held) =>
        Effect.sync(() => {
          now = held
        }),
      ),
    )
    yield* membership.pipe(Stream.runDrain, Effect.forkScoped)

    return {
      membership,
      current: () => now,
      watch: (ids) =>
        ids.length === 0
          ? Effect.void
          : Effect.acquireRelease(Effect.andThen(counted(ids, 1), reconcile), () =>
              Effect.andThen(counted(ids, -1), reconcile),
            ),
    }
  })
