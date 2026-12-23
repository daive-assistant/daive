import {
  activityOf,
  isSleeping,
  type RunSummary,
  type SessionSummary,
  type TargetActivity,
  targetKey,
} from "@daive/sdk/contracts"
import { Runs, Sessions } from "@daive/sdk/server"
import { Effect, Ref, type Scope, Stream, SubscriptionRef } from "effect"
import { PAGE_KIND, type PageWork } from "../../shared/index.ts"

/**
 * What Daive does on each page, kept current: the runs on it and the sessions they opened. Read
 * from the core's runs and sessions alone; nothing here reads Notion. Everything answers at once,
 * from memory.
 */

/** How many runs are read when the plugin starts: what `Runs.changes` gives after. */
const RUNS_AT_START = 500

export interface Work {
  /** The work on the page `id`, now. */
  readonly of: (id: string) => PageWork
  /**
   * The pages something works on now: a run on them is queued, runs or waits, or a session one of
   * their runs opened works, waits for me or sleeps. What keeps an opened page shown past its day.
   */
  readonly working: () => ReadonlySet<string>
  /** The sessions opened by a run on the page `id` that are still under way, latest first. */
  readonly sessionsOn: (id: string) => ReadonlyArray<string>
  /**
   * Whether the session `id` is still under way: held, and neither failed nor interrupted. One
   * between two turns is, since I may go on with it: what it read of a page is still watched.
   */
  readonly underWay: (id: string) => boolean
  /** At once, then after each change of the runs or the sessions. */
  readonly changes: Stream.Stream<void>
}

/** What the answers are read from, built again on each change. */
interface Index {
  readonly activity: ReadonlyMap<string, TargetActivity>
  /** The sessions of the runs on each page, latest first, by the page's id. */
  readonly sessions: ReadonlyMap<string, ReadonlyArray<SessionSummary>>
  readonly underWay: ReadonlySet<string>
  readonly working: ReadonlySet<string>
}

const EMPTY: Index = {
  activity: new Map(),
  sessions: new Map(),
  underWay: new Set(),
  working: new Set(),
}

const isUnderWay = (session: SessionSummary): boolean =>
  session.status !== "failed" && session.status !== "interrupted"

/** The ids of the pages among a run's targets, once each. */
const pagesOfRun = (run: RunSummary): ReadonlyArray<string> => [
  ...new Set(
    Object.values(run.targets).flatMap((refs) =>
      refs.filter((ref) => ref.kind === PAGE_KIND).map((ref) => ref.id),
    ),
  ),
]

/** The index of `runs` and `sessions`. Pure. */
export const workIndexOf = (
  runs: ReadonlyArray<RunSummary>,
  sessions: ReadonlyArray<SessionSummary>,
): Index => {
  const pages = new Map(runs.map((run) => [run.id, pagesOfRun(run)]))
  const activity = activityOf(runs, sessions)
  const onPage = new Map<string, Array<SessionSummary>>()
  const working = new Set(
    [...activity.values()].flatMap((one) => (one.target.kind === PAGE_KIND ? [one.target.id] : [])),
  )
  for (const session of sessions.toSorted((a, b) => b.createdAt - a.createdAt)) {
    for (const page of session.run === null ? [] : (pages.get(session.run) ?? [])) {
      const held = onPage.get(page)
      if (held === undefined) onPage.set(page, [session])
      else held.push(session)
      if (isSleeping(session.sleep) && isUnderWay(session)) working.add(page)
    }
  }
  return {
    activity,
    sessions: onPage,
    underWay: new Set(sessions.filter(isUnderWay).map((session) => session.id)),
    working,
  }
}

/** The runs that opened a session of `sessions` under way and that `runs` does not hold. Pure. */
export const missingRunsOf = (
  runs: ReadonlyArray<RunSummary>,
  sessions: ReadonlyArray<SessionSummary>,
): ReadonlyArray<string> => {
  const known = new Set(runs.map((run) => run.id))
  return [
    ...new Set(
      sessions.flatMap((session) =>
        session.run !== null && !known.has(session.run) && isUnderWay(session) ? [session.run] : [],
      ),
    ),
  ]
}

export const makeWork: Effect.Effect<Work, never, Runs | Sessions | Scope.Scope> = Effect.gen(
  function* () {
    const runs = yield* Runs
    const sessions = yield* Sessions
    const latestRuns = yield* Ref.make<ReadonlyArray<RunSummary>>(
      yield* runs.list({ limit: RUNS_AT_START }),
    )
    const latestSessions = yield* Ref.make<ReadonlyArray<SessionSummary>>(yield* sessions.list)
    /** The runs of sessions under way that left the core's last ones, read one by one. */
    const older = yield* Ref.make<ReadonlyMap<string, RunSummary>>(new Map())
    const index = yield* SubscriptionRef.make<Index>(EMPTY)

    const settle = Effect.gen(function* () {
      const all = yield* Ref.get(latestSessions)
      const now = yield* Ref.get(latestRuns)
      const before = yield* Ref.get(older)
      const wanted = new Set(missingRunsOf(now, all))
      const kept = new Map([...before].filter(([id]) => wanted.has(id)))
      for (const id of wanted) {
        if (kept.has(id)) continue
        const run = yield* Effect.option(runs.get(id))
        if (run._tag === "Some") kept.set(id, run.value)
      }
      yield* Ref.set(older, kept)
      yield* SubscriptionRef.set(index, workIndexOf([...now, ...kept.values()], all))
    })

    yield* settle
    yield* Stream.merge(
      Stream.mapEffect(runs.changes, (all) => Ref.set(latestRuns, all)),
      Stream.mapEffect(sessions.changes, (all) => Ref.set(latestSessions, all)),
    ).pipe(
      Stream.runForEach(() => settle),
      Effect.forkScoped,
    )

    const now = () => SubscriptionRef.getUnsafe(index)
    return {
      of: (id) => ({
        activity: now().activity.get(targetKey({ kind: PAGE_KIND, id })) ?? null,
        sessions: (now().sessions.get(id) ?? []).map((session) => ({
          id: session.id,
          title: session.title,
          status: session.status,
          createdAt: session.createdAt,
        })),
      }),
      working: () => now().working,
      sessionsOn: (id) =>
        (now().sessions.get(id) ?? []).filter(isUnderWay).map((session) => session.id),
      underWay: (id) => now().underWay.has(id),
      changes: SubscriptionRef.changes(index).pipe(Stream.map(() => undefined)),
    }
  },
)
