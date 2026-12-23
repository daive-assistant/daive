import { Refused } from "@daive/sdk/contracts"
import {
  type Batch,
  type BatchRow,
  type Connection,
  type DataSourceHandle,
  type GraphQLClient,
  PluginSettings,
  type ReadContext,
  type RemoteError,
  type Row,
  SourceFailed,
  Store,
} from "@daive/sdk/server"
import {
  Clock,
  Effect,
  Option,
  Queue,
  Ref,
  Schema,
  type Scope,
  Stream,
  SubscriptionRef,
} from "effect"
import { LinearMessages as M } from "../../messages.ts"
import {
  CURSOR_ID,
  CursorRow,
  type Drift,
  dayOf,
  type FilterGroup,
  filterOf,
  type Gap,
  ISSUES_AT_MOST,
  type Issue,
  type IssueItem,
  type IssueState,
  type IssuesPage,
  type IssuesQuery,
  issueMatches,
  LIST_VIEWS,
  type LinearState,
  linearViewsOf,
  openBlockersOf,
  Person,
  STATE_TYPES,
  SYNCED_KEY,
  type SyncedParams,
  stageOf,
  stepOf,
  Team,
  type UnreadableFile,
  type Work,
} from "../../shared/index.ts"
import type { LinearConnection, RateLimits } from "../adapters/graphql.ts"
import {
  CHANGES_PAGES,
  COPY_PAGES,
  CUT_AT,
  carriedBlockers,
  changeWanted,
  copiedTeamsOf,
  copyFilterOf,
  isCopied,
  MINE_FILTER,
  type Plan,
  pauseOf,
  planOf,
} from "../domain/copy.ts"
import { issueOf, issueOfRow, issueRowOf, personOf, teamOf } from "../domain/issue.ts"
import type { LinearNotification } from "../domain/news.ts"
import {
  ChangesAnswer,
  copyIssuesQuery,
  IdsAnswer,
  ISSUES_PAGE,
  IssuesAnswer,
  IssuesByIdAnswer,
  issueChangesQuery,
  issueIdsQuery,
  issuesByIdQuery,
  LabelsAnswer,
  type LinearRequest,
  labelsQuery,
  MembersAnswer,
  membersQuery,
  NotificationsAnswer,
  notificationsQuery,
  OrganizationAnswer,
  organizationQuery,
  TeamsAnswer,
  teamsQuery,
  ViewerAnswer,
  viewerQuery,
} from "../domain/queries.ts"
import type { Gaps } from "./gaps.ts"
import type { Notices } from "./notices.ts"
import { readSettings } from "./settings.ts"
import { type Following, issueViewOf, type Views } from "./views.ts"
import type { Works } from "./work.ts"

/**
 * The copy of Linear in the store: the source `synced`, read in phases (`domain/copy.ts`), and what
 * the RPCs read of it. Between two batches of the copy the next one starts at once: `applied`
 * leaves a token in a queue, and a fiber of the plugin asks for the read (`applied` may not ask
 * for a read of its own instance). Under a fifth of Linear's hour left, the regular reads fail
 * until the reset, and a fiber reads again then.
 */

/** The pace of Linear's limits: until when the reads wait, kept in memory. */
export interface Pace {
  readonly pausedUntil: SubscriptionRef.SubscriptionRef<number | null>
  /** Told Linear's limits after each answer (`makeGraphQL`). */
  readonly heard: (limits: RateLimits) => Effect.Effect<void>
}

export const makePace: Effect.Effect<Pace> = Effect.gen(function* () {
  const pausedUntil = yield* SubscriptionRef.make<number | null>(null)
  return {
    pausedUntil,
    heard: (limits) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) => {
        const until = pauseOf(limits, now)
        return until === null
          ? Effect.void
          : SubscriptionRef.update(pausedUntil, (held) => Math.max(held ?? 0, until))
      }),
  }
})

/** The issue rows of the copy, by id. */
const issuesOf = (rows: ReadonlyArray<Row>): Map<string, Issue> => {
  const issues = new Map<string, Issue>()
  for (const row of rows) {
    const issue = issueOfRow(row)
    if (issue !== null) issues.set(issue.id, issue)
  }
  return issues
}

const decodeCursor = Schema.decodeUnknownOption(CursorRow)
const decodeTeam = Schema.decodeUnknownOption(Team)
const decodePerson = Schema.decodeUnknownOption(Person)

const cursorOf = (rows: ReadonlyArray<Row>): CursorRow | null => {
  const row = rows.find((one) => String(one.id) === CURSOR_ID)
  return row === undefined ? null : Option.getOrNull(decodeCursor(row.data))
}

export const teamsOfRows = (rows: ReadonlyArray<Row>): ReadonlyArray<Team> =>
  rows.flatMap((row) => Option.toArray(decodeTeam(row.data)))

/** Each team's current cycle, by team id: whether an issue's cycle is the current one. */
export const cyclesOf = (teams: ReadonlyArray<Team>): ReadonlyMap<string, string> =>
  new Map(
    teams.flatMap((team) =>
      team.activeCycle === null ? [] : [[team.id, team.activeCycle.id] as const],
    ),
  )

const iso = (at: number) => new Date(at).toISOString()

/** What the workspace holds besides the issues, read again every 10 minutes. */
interface Workspace {
  readonly teams: ReadonlyArray<Team>
  readonly copied: ReadonlyArray<Team>
  readonly rows: Readonly<Record<string, ReadonlyArray<BatchRow>>>
  readonly linearViews: CursorRow["linearViews"]
}

/** The order of state types in the list, and of priorities: urgent first, none last. */
const typeRank = (issue: Issue) => STATE_TYPES.indexOf(issue.state.type)
const priorityRank = (issue: Issue) => (issue.priority === 0 ? 5 : issue.priority)

/** The list's order: by state type, then priority, then the latest change first. */
export const listOrder = (a: Issue, b: Issue): number =>
  typeRank(a) - typeRank(b) ||
  priorityRank(a) - priorityRank(b) ||
  b.updatedAt.localeCompare(a.updatedAt)

/** Every state of the teams, by id: what a drift names by id. */
export const statesOf = (teams: ReadonlyArray<Team>): ReadonlyMap<string, IssueState> =>
  new Map(
    teams.flatMap((team) =>
      team.states.map(
        (state) => [state.id, { id: state.id, name: state.name, type: state.type }] as const,
      ),
    ),
  )

/**
 * An issue as the list shows it: its stage, where it stands here given its work and drift, and
 * where Linear is behind.
 */
export const itemOf = (
  issue: Issue,
  work: Work,
  drift: Drift | null,
  gap: Gap | null = null,
): IssueItem => {
  const { step, why } = stepOf(issue, work, drift)
  return {
    issue,
    stage: stageOf(issue),
    step,
    why,
    work,
    drift,
    gap,
    blockedBy: openBlockersOf(issue),
  }
}

export interface Sync {
  readonly source: DataSourceHandle<SyncedParams>
  readonly state: Stream.Stream<LinearState>
  /** The issues of a view that pass a filter: refused when the view is none or the filter does not read. */
  readonly issues: (query: IssuesQuery) => Stream.Stream<IssuesPage, Refused>
  /** An issue of the copy, by id. */
  readonly byId: (id: string) => Effect.Effect<Issue | null>
  /** An issue of the copy, by key. */
  readonly byKey: (key: string) => Effect.Effect<Issue | null>
  /** An issue read from Linear now, by id: `null` when Linear has none it lets me see. */
  readonly read: (id: string) => Effect.Effect<Issue | null, RemoteError>
  /** The keys of the teams the copy knows, now. */
  readonly knownTeams: Effect.Effect<ReadonlyArray<string>>
  /** My handle in Linear, now: `null` before the first read. */
  readonly myHandle: Effect.Effect<string | null>
  /** An issue as the list shows it now: with its work here and what changed under an agent. */
  readonly item: (issue: Issue) => Effect.Effect<IssueItem>
  /** The issues where Linear is behind, those I ignored left out: at once, then on every change. */
  readonly behind: Stream.Stream<ReadonlyArray<IssueItem>>
}

export const makeSync = (input: {
  readonly graphql: GraphQLClient<LinearConnection>
  readonly connection: Connection<LinearConnection>
  readonly pace: Pace
  readonly views: Views
  readonly following: Following
  /** The teams where the key cannot write, learned from Linear's refusals. */
  readonly readOnlyTeams: SubscriptionRef.SubscriptionRef<ReadonlyArray<string>>
  /** The folder rules that cannot be read, kept by the folders. */
  readonly unreadableFolders: SubscriptionRef.SubscriptionRef<ReadonlyArray<UnreadableFile>>
  /** What Daive does on each issue, and what changed in Linear under an agent. */
  readonly works: Works
  /** Where Linear is behind what Daive sees. */
  readonly gaps: Gaps
  /** What a live read tells: the events it records and the notices it sends. */
  readonly notices: Notices
}): Effect.Effect<Sync, never, Store | PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    const {
      graphql,
      connection,
      pace,
      views,
      following,
      readOnlyTeams,
      unreadableFolders,
      works,
      gaps,
      notices,
    } = input
    const store = yield* Store
    const settings = yield* PluginSettings
    const withSettings = Effect.provideService(PluginSettings, settings)
    const next = yield* Queue.unbounded<void>()
    const continues = yield* Ref.make(false)
    // The read just applied was a pass of the live phase: only its changes may be a drift.
    const live = yield* Ref.make(false)
    // Linear's notifications that pass read, and where they start: told with what the pass changed.
    const heard = yield* Ref.make<{
      readonly notifications: ReadonlyArray<LinearNotification>
      readonly since: number
    }>({ notifications: [], since: 0 })

    const ask = <A, I>(c: LinearConnection, request: LinearRequest, schema: Schema.Codec<A, I>) =>
      graphql.query(c, request, schema).pipe(Effect.mapError(connection.sourceFailedOf))

    /** Up to `most` pages of a list, from `after`. */
    const pages = <N, A, I>(
      c: LinearConnection,
      make: (after: string | null) => LinearRequest,
      schema: Schema.Codec<A, I>,
      list: (answer: A) => {
        readonly nodes: ReadonlyArray<N>
        readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null }
      },
      from: string | null,
      most: number,
    ) =>
      Effect.gen(function* () {
        const items: Array<N> = []
        let after = from
        for (let page = 0; page < most; page++) {
          const { nodes, pageInfo } = list(yield* ask(c, make(after), schema))
          items.push(...nodes)
          if (!pageInfo.hasNextPage || pageInfo.endCursor === null) {
            return { items, after: null, more: false }
          }
          after = pageInfo.endCursor
        }
        return { items, after, more: true }
      })

    /** The teams, their states, the labels, the projects, the views and the people of the copy. */
    const readWorkspace = (c: LinearConnection, me: Person, named: ReadonlyArray<string>) =>
      Effect.gen(function* () {
        const { teams } = yield* ask(c, teamsQuery, TeamsAnswer)
        const labels = yield* pages(
          c,
          labelsQuery,
          LabelsAnswer,
          (answer) => answer.issueLabels,
          null,
          4,
        )
        const organization = yield* ask(c, organizationQuery, OrganizationAnswer)
        const memberOf = organization.viewer.teams.nodes.map((team) => team.id)
        const bare = teams.nodes.map((node) => teamOf(node, []))
        const copied = copiedTeamsOf(named, bare, memberOf)
        const people = new Map<string, Person & { readonly isMe: boolean }>([
          [me.id, { ...me, isMe: true }],
        ])
        const members = new Map<string, ReadonlyArray<string>>()
        for (const team of copied) {
          const answer = yield* ask(c, membersQuery(team.id), MembersAnswer)
          members.set(
            team.id,
            answer.team.members.nodes.map((user) => user.id),
          )
          for (const user of answer.team.members.nodes) {
            people.set(user.id, { ...personOf(user), isMe: user.isMe })
          }
        }
        const all = teams.nodes.map((node) => teamOf(node, members.get(node.id) ?? []))
        return {
          teams: all,
          copied: all.filter((team) => copied.some((one) => one.id === team.id)),
          linearViews: organization.customViews.nodes.map((view) => ({
            id: view.id,
            name: view.name,
            team: view.team?.key ?? null,
          })),
          rows: {
            team: all.map((team) => ({ id: team.id, data: team })),
            label: labels.items.map((label) => ({
              id: label.id,
              data: { id: label.id, name: label.name, team: label.team?.id ?? null },
            })),
            project: organization.projects.nodes.map((project) => ({
              id: project.id,
              data: { id: project.id, name: project.name },
            })),
            user: [...people.values()].map((person) => ({ id: person.id, data: person })),
          },
        } satisfies Workspace
      })

    /** Who the key is, and in which workspace. */
    const readViewer = (c: LinearConnection) =>
      Effect.map(ask(c, viewerQuery, ViewerAnswer), ({ viewer, organization }) => ({
        me: personOf({ ...viewer, isMe: true }),
        organization,
      }))

    /** Whole issues by id, 50 a request. */
    const readIssues = (
      c: LinearConnection,
      ids: ReadonlyArray<string>,
      cycles: ReadonlyMap<string, string>,
    ) =>
      Effect.gen(function* () {
        const read: Array<Issue> = []
        for (let at = 0; at < ids.length; at += ISSUES_PAGE) {
          const answer = yield* ask(
            c,
            issuesByIdQuery(ids.slice(at, at + ISSUES_PAGE)),
            IssuesByIdAnswer,
          )
          for (const node of answer.issues.nodes) {
            if (node.archivedAt === null) read.push(issueOf(node, cycles))
          }
        }
        return read
      })

    const cursorRowOf = (cursor: CursorRow): BatchRow => ({ id: CURSOR_ID, data: cursor })

    /** What the workspace's rows are in a full batch that did not read them again: kept. */
    const keptWorkspace = (known: (kind: string) => Effect.Effect<ReadonlyArray<Row>>) =>
      Effect.gen(function* () {
        const kept: Record<string, ReadonlyArray<BatchRow>> = {}
        for (const kind of ["team", "label", "project", "user"]) {
          kept[kind] = (yield* known(kind)).map((row) => ({ id: row.id, kept: true as const }))
        }
        return kept
      })

    /** The first read, or a new start: who I am, the workspace, then my open issues. */
    const start = (c: LinearConnection, named: ReadonlyArray<string>, now: number) =>
      Effect.gen(function* () {
        const { me, organization } = yield* readViewer(c)
        const workspace = yield* readWorkspace(c, me, named)
        const mine = yield* pages(
          c,
          (after) => copyIssuesQuery(MINE_FILTER, after),
          IssuesAnswer,
          (answer) => answer.issues,
          null,
          COPY_PAGES,
        )
        const cycles = cyclesOf(workspace.teams)
        const cursor: CursorRow = {
          organization: organization.id,
          me: me.id,
          phase: "copy",
          after: null,
          through: iso(now),
          checkedAt: now,
          organizationAt: now,
          cut: false,
          organizationName: organization.name,
          organizationKey: organization.urlKey,
          teams: workspace.copied.map((team) => team.key),
          linearViews: workspace.linearViews,
        }
        return {
          // Full: a key of another workspace leaves nothing of the one before.
          full: true,
          rows: {
            ...workspace.rows,
            issue: mine.items.map((node) => issueRowOf(issueOf(node, cycles))),
            cursor: [cursorRowOf(cursor)],
          },
        } satisfies Batch
      })

    /**
     * A live pass, the hourly one included: its changes are told, with Linear's notifications new
     * since `since`, read at each pass.
     */
    const hear = (c: LinearConnection, since: string) =>
      Effect.gen(function* () {
        yield* Ref.set(live, true)
        const spoken = yield* ask(c, notificationsQuery, NotificationsAnswer)
        yield* Ref.set(heard, {
          notifications: spoken.notifications.nodes,
          since: Date.parse(since),
        })
      })

    const read = (params: SyncedParams, context: ReadContext) =>
      Effect.gen(function* () {
        yield* Ref.set(continues, false)
        yield* Ref.set(live, false)
        yield* Ref.set(heard, { notifications: [], since: 0 })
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
        const cursor = cursorOf(yield* context.known("cursor"))
        const plan: Plan = planOf(cursor, context.first, now)
        // Started, the copy goes on at once with its first batch.
        if (plan._tag === "Start" || cursor === null) {
          const started = yield* start(c, params.teams, now)
          yield* Ref.set(continues, true)
          return started
        }

        // Every 10 minutes: the same workspace, and its teams, labels and people again.
        let workspace: Workspace | null = null
        if (plan.organization) {
          const viewer = yield* readViewer(c)
          if (viewer.organization.id !== cursor.organization) {
            const started = yield* start(c, params.teams, now)
            yield* Ref.set(continues, true)
            return started
          }
          workspace = yield* readWorkspace(c, viewer.me, params.teams)
        }
        const teams = workspace?.teams ?? teamsOfRows(yield* context.known("team"))
        const copied = workspace?.copied ?? teams.filter((team) => cursor.teams.includes(team.key))
        const teamIds = new Set(copied.map((team) => team.id))
        const cycles = cyclesOf(teams)
        const moved: CursorRow = {
          ...cursor,
          ...(workspace === null
            ? {}
            : {
                organizationAt: now,
                teams: workspace.copied.map((team) => team.key),
                linearViews: workspace.linearViews,
              }),
        }
        const workspaceRows = workspace?.rows ?? {}

        if (plan._tag === "Copy") {
          const found = yield* pages(
            c,
            (after) => copyIssuesQuery(copyFilterOf([...teamIds], now), after),
            IssuesAnswer,
            (answer) => answer.issues,
            plan.after,
            COPY_PAGES,
          )
          const held = new Set((yield* context.known("issue")).map((row) => String(row.id)))
          for (const node of found.items) held.add(node.id)
          const cut = found.more && held.size >= CUT_AT
          const done = !found.more || cut
          yield* Ref.set(continues, !done)
          return {
            full: false,
            rows: {
              ...workspaceRows,
              issue: found.items.map((node) => issueRowOf(issueOf(node, cycles))),
              cursor: [
                cursorRowOf(
                  done
                    ? { ...moved, phase: "live", after: null, checkedAt: now, cut }
                    : { ...moved, after: found.after },
                ),
              ],
            },
          } satisfies Batch
        }

        const held = issuesOf(yield* context.known("issue"))

        // Every hour: every issue of the copy listed, what the changes do not say removed.
        if (plan.check) {
          const listed = yield* pages(
            c,
            (after) => issueIdsQuery(copyFilterOf([...teamIds], now), after),
            IdsAnswer,
            (answer) => answer.issues,
            null,
            Math.ceil((CUT_AT * 2) / 250),
          )
          const kept: Array<BatchRow> = []
          const wanted: Array<string> = []
          let count = 0
          for (const one of listed.items) {
            const was = held.get(one.id)
            if (was !== undefined && was.updatedAt === one.updatedAt)
              kept.push({ id: one.id, kept: true })
            else if (was !== undefined || !cursor.cut || count < CUT_AT) wanted.push(one.id)
            else continue
            count++
          }
          const fresh = (yield* readIssues(c, wanted, cycles)).filter((issue) =>
            isCopied(issue, teamIds, now),
          )
          const carried = carriedBlockers(held, fresh).filter((issue) =>
            kept.some((one) => one.id === issue.id),
          )
          const carriedIds = new Set(carried.map((issue) => issue.id))
          // A live pass too: what it read again changed in Linear, and is told as any change.
          yield* hear(c, plan.since)
          return {
            full: true,
            rows: {
              ...(workspace === null ? yield* keptWorkspace(context.known) : workspaceRows),
              issue: [
                ...kept.filter((one) => !carriedIds.has(String(one.id))),
                ...[...fresh, ...carried].map(issueRowOf),
              ],
              cursor: [cursorRowOf({ ...moved, through: iso(now), checkedAt: now })],
            },
          } satisfies Batch
        }

        const changes = yield* pages(
          c,
          (after) => issueChangesQuery(plan.since, after),
          ChangesAnswer,
          (answer) => answer.issues,
          null,
          CHANGES_PAGES,
        )
        // Too many changes (a machine that slept): the copy starts again, emptying nothing.
        if (changes.more) {
          yield* Ref.set(continues, true)
          return {
            full: false,
            rows: {
              ...workspaceRows,
              cursor: [cursorRowOf({ ...moved, phase: "copy", after: null, through: iso(now) })],
            },
          } satisfies Batch
        }
        const toRead: Array<string> = []
        const gone = new Set<string>()
        for (const change of changes.items) {
          const wanted = changeWanted(change, { teamIds, me: cursor.me, held: held.get(change.id) })
          if (wanted === "read") toRead.push(change.id)
          if (wanted === "gone") gone.add(change.id)
        }
        const changed: Array<Issue> = []
        for (const issue of yield* readIssues(c, [...new Set(toRead)], cycles)) {
          if (isCopied(issue, teamIds, now)) changed.push(issue)
          else if (held.has(issue.id)) gone.add(issue.id)
        }
        // Read and unread alike: an archived issue is not given by `IssuesById` when gone.
        for (const id of toRead) {
          if (held.has(id) && !changed.some((issue) => issue.id === id)) gone.add(id)
        }
        const carried = carriedBlockers(held, changed).filter((issue) => !gone.has(issue.id))
        yield* hear(c, plan.since)
        return {
          full: false,
          rows: {
            ...workspaceRows,
            issue: [...changed, ...carried].map(issueRowOf),
            cursor: [cursorRowOf({ ...moved, through: iso(now) })],
          },
          gone: { issue: [...gone] },
        } satisfies Batch
      })

    const source = yield* store.source<SyncedParams>("synced", {
      read,
      // The next batch of the copy, at once: through the queue, never a read asked from here.
      applied: (applied) =>
        Effect.gen(function* () {
          // What a live pass changed that is not Daive's own, on an issue an agent works on, and
          // what it says: nothing is told for a first read, nor for a pass that was not a live one.
          if (!applied.first && (yield* Ref.get(live))) {
            const changed = (applied.kinds.issue?.changed ?? []).flatMap(({ before, after }) => {
              if (applied.mine("issue", after.id)) return []
              const was = issueOfRow(before)
              const now = issueOfRow(after)
              return was === null || now === null ? [] : [{ before: was, after: now }]
            })
            const drifted =
              changed.length > 0
                ? yield* works.changed(changed, yield* Clock.currentTimeMillis)
                : []
            const { notifications, since } = yield* Ref.get(heard)
            yield* notices.tell({ applied, notifications, since, drifted })
          }
          if (yield* Ref.get(continues)) yield* Queue.offer(next, undefined)
        }),
    })
    yield* Stream.fromQueue(next).pipe(
      Stream.runForEach(() => source.refresh(SYNCED_KEY)),
      Effect.forkScoped,
    )
    // Once Linear's hour starts again, read at once: the first read that works sets the pace again.
    yield* SubscriptionRef.changes(pace.pausedUntil).pipe(
      Stream.runForEach((until) =>
        until === null
          ? Effect.void
          : Effect.gen(function* () {
              const now = yield* Clock.currentTimeMillis
              yield* Effect.sleep(Math.max(0, until - now))
              const still = yield* SubscriptionRef.get(pace.pausedUntil)
              if (still !== until) return
              yield* SubscriptionRef.set(pace.pausedUntil, null)
              yield* source.refresh()
            }),
      ),
      Effect.forkScoped,
    )

    // Opened once a key is there; a key gone keeps the copy (the core closes an instance nobody
    // opens again after a while). Opening it reads it; a change once it is open reads it again.
    const opened = yield* Ref.make(false)
    const follow = Effect.gen(function* () {
      const c = yield* connection.optional
      if (c === null) return
      const { teams, pollEverySeconds } = yield* withSettings(readSettings)
      const was = yield* Ref.getAndSet(opened, true)
      yield* source.open(SYNCED_KEY, { teams: [...teams] }, { everyMs: pollEverySeconds * 1000 })
      if (was) yield* source.refresh(SYNCED_KEY)
    })
    yield* follow
    yield* connection.changes.pipe(
      Stream.runForEach(() => follow),
      Effect.forkScoped,
    )

    /** How many open issues of the copy need me now: only those that may are read. */
    const needsMe = Effect.gen(function* () {
      let count = 0
      const states = statesOf(teamsOfRows(yield* store.rows({ kind: "team" })))
      for (const id of yield* works.mayNeedMe) {
        const row = yield* store.get("issue", id)
        const issue = Option.isSome(row) ? issueOfRow(row.value) : null
        if (issue === null) continue
        const { step } = stepOf(issue, yield* works.of(issue), works.driftOf(id, states))
        if (step === "needsMe") count++
      }
      return count
    })

    const state: Stream.Stream<LinearState> = Stream.mergeAll(
      [
        Stream.map(store.watch({ kind: "cursor" }), () => undefined),
        Stream.map(store.watch({ kind: "team" }), () => undefined),
        Stream.map(SubscriptionRef.changes(pace.pausedUntil), () => undefined),
        Stream.map(settings.changes, () => undefined),
        Stream.map(settings.secretsChanges, () => undefined),
        Stream.map(views.changes, () => undefined),
        Stream.map(views.unreadable, () => undefined),
        Stream.map(SubscriptionRef.changes(readOnlyTeams), () => undefined),
        Stream.map(SubscriptionRef.changes(unreadableFolders), () => undefined),
        works.changes,
        gaps.changes,
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Stream.debounce("50 millis"),
      Stream.mapEffect(() =>
        Effect.gen(function* () {
          if ((yield* connection.optional) === null) return { _tag: "NotConfigured" } as const
          const cursor = cursorOf(yield* store.rows({ kind: "cursor" }))
          const teams = teamsOfRows(yield* store.rows({ kind: "team" }))
          const me = (yield* store.rows({ kind: "user", where: { isMe: true } }))[0]
          const { allowWrites } = yield* withSettings(readSettings)
          const pausedUntil = yield* SubscriptionRef.get(pace.pausedUntil)
          const person = me === undefined ? null : Option.getOrNull(decodePerson(me.data))
          return {
            _tag: "Ready",
            me:
              person === null ? null : { id: person.id, name: person.name, handle: person.handle },
            organization:
              cursor === null
                ? null
                : {
                    id: cursor.organization,
                    name: cursor.organizationName,
                    urlKey: cursor.organizationKey,
                  },
            teams: teams.map((team) => ({ id: team.id, key: team.key, name: team.name })),
            views: views.current().map((one) => issueViewOf(one.made)),
            unreadableViews: views
              .currentUnreadable()
              // Named as the repository has it, never by where it is on this machine.
              .map((one) => ({
                file: `views/${one.file.split(/[\\/]/).at(-1) ?? one.id}`,
                reason: one.reason,
              })),
            unreadableFolders: [...(yield* SubscriptionRef.get(unreadableFolders))],
            linearViews: cursor?.linearViews ?? [],
            writes: {
              allowed: allowWrites,
              readOnlyTeams: [...(yield* SubscriptionRef.get(readOnlyTeams))],
            },
            sync: {
              phase: cursor === null ? "mine" : cursor.phase,
              copied: yield* store.count({ kind: "issue" }),
              teams: cursor?.teams ?? [],
              cut: cursor?.cut ?? false,
            },
            pausedUntil,
            behind: gaps.ids().length,
            drifted: works.drifted(),
            needsMe: yield* needsMe,
          } as const
        }),
      ),
      Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
    )

    /** My handle in Linear, for `assignee:me`; none before the first read. */
    const myHandle = store.watch({ kind: "user", where: { isMe: true } }).pipe(
      Stream.map((rows) => {
        const row = rows[0]
        return row === undefined ? null : (Option.getOrNull(decodePerson(row.data))?.handle ?? null)
      }),
    )

    /** The filter of a view: the fixed ones keep everything (`mine` reads only mine). */
    const viewFilterOf = (view: string): FilterGroup | null | "missing" => {
      if (LIST_VIEWS.some((one) => one === view)) return null
      const made = views.current().find((one) => one.made.id === view)
      return made === undefined ? "missing" : made.filter
    }

    const issues = (query: IssuesQuery): Stream.Stream<IssuesPage, Refused> =>
      Stream.unwrap(
        Effect.gen(function* () {
          const parsed = filterOf(query.filter)
          if (parsed._tag === "Error") return yield* new Refused({ message: parsed.error.message })
          const written = parsed.filter
          const first = viewFilterOf(query.view)
          if (first === "missing")
            return yield* new Refused({ message: M.text("views.refused.missing") })
          // The Linear views it names are read while the list is open, a view of mine's as long as it is.
          yield* following.watch(linearViewsOf(written))
          const rows = store.watch(
            query.view === "mine" ? { kind: "issue", where: { mine: true } } : { kind: "issue" },
          )
          return Stream.zipLatestAll(
            rows,
            following.membership,
            views.changes,
            myHandle,
            works.changes,
            gaps.changes,
          ).pipe(
            Stream.mapEffect(([rows, membership, _views, me]) =>
              Effect.gen(function* () {
                const viewFilter = viewFilterOf(query.view)
                if (viewFilter === "missing") {
                  return yield* new Refused({ message: M.text("views.refused.missing") })
                }
                const today = dayOf(yield* Clock.currentTimeMillis)
                const passes = (issue: Issue) => {
                  const context = { linearViews: membership.get(issue.id) ?? [], today }
                  return (
                    (viewFilter === null || issueMatches(viewFilter, issue, context, me)) &&
                    issueMatches(written, issue, context, me)
                  )
                }
                const all = [...issuesOf(rows).values()].filter(passes).toSorted(listOrder)
                const states = statesOf(teamsOfRows(yield* store.rows({ kind: "team" })))
                const items = yield* Effect.forEach(all.slice(0, ISSUES_AT_MOST), (issue) =>
                  Effect.map(works.of(issue), (work) =>
                    itemOf(issue, work, works.driftOf(issue.id, states), gaps.of(issue.id)),
                  ),
                )
                return { items, total: all.length }
              }),
            ),
            Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
          )
        }),
      )

    const byId = (id: string) =>
      Effect.map(store.get("issue", id), (row) =>
        Option.isSome(row) ? issueOfRow(row.value) : null,
      )

    const byKey = (key: string) =>
      Effect.map(store.rows({ kind: "issue", where: { key } }), (rows) => {
        const row = rows[0]
        return row === undefined ? null : issueOfRow(row)
      })

    const readOne = (id: string) =>
      Effect.gen(function* () {
        const c = yield* connection.optional
        if (c === null) return null
        const teams = teamsOfRows(yield* store.rows({ kind: "team" }))
        const answer = yield* graphql.query(c, issuesByIdQuery([id]), IssuesByIdAnswer)
        const node = answer.issues.nodes.find((one) => one.id === id && one.archivedAt === null)
        return node === undefined ? null : issueOf(node, cyclesOf(teams))
      })

    const item = (issue: Issue) =>
      Effect.gen(function* () {
        const states = statesOf(teamsOfRows(yield* store.rows({ kind: "team" })))
        return itemOf(
          issue,
          yield* works.of(issue),
          works.driftOf(issue.id, states),
          gaps.of(issue.id),
        )
      })

    const behind: Stream.Stream<ReadonlyArray<IssueItem>> = gaps.changes.pipe(
      Stream.mapEffect(() =>
        Effect.gen(function* () {
          const found: Array<Issue> = []
          for (const id of gaps.ids()) {
            const issue = yield* byId(id)
            if (issue !== null) found.push(issue)
          }
          const items = yield* Effect.forEach(found.toSorted(listOrder), item)
          return items.filter((one) => one.gap !== null)
        }),
      ),
      Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
    )

    return {
      source,
      state,
      issues,
      item,
      behind,
      byId,
      byKey,
      read: readOne,
      myHandle: Effect.map(store.rows({ kind: "user", where: { isMe: true } }), (rows) => {
        const row = rows[0]
        return row === undefined ? null : (Option.getOrNull(decodePerson(row.data))?.handle ?? null)
      }),
      knownTeams: Effect.map(store.rows({ kind: "team" }), (rows) =>
        teamsOfRows(rows).map((team) => team.key),
      ),
    }
  })
