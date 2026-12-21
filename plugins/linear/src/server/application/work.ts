import type { LinkedEnd, RunSummary, SessionSummary } from "@daive/sdk/contracts"
import { Catalog, type FileTooNew, PluginFiles, Runs, Sessions } from "@daive/sdk/server"
import { Effect, Ref, type Scope, Stream, SubscriptionRef } from "effect"
import {
  type Drift,
  type DriftEntry,
  type DriftField,
  DriftFile,
  driftOf,
  driftOfEntry,
  EMPTY_DRIFT,
  ISSUE_KIND,
  type Issue,
  type IssueState,
  stillWorked,
  type Work,
  withDrift,
} from "../../shared/index.ts"
import {
  agentSessionsOf,
  missingRunsOf,
  type WorkIndex,
  workIndexOf,
  workOf,
} from "../domain/work.ts"

/**
 * What Daive does on each issue, kept current: the runs on it and the sessions they opened (the
 * core's last 500 runs, and one by one the runs of a session still under way that left them), and
 * what other kinds link to it (`Catalog.linkedOf`). No other plugin is named: a merge request is an
 * end like any other, open or ready to merge by its own stages.
 *
 * And what changed in Linear while an agent works on an issue (`drift.json` of the plugin's data):
 * written once a live read of the copy applied a change that is not Daive's, gone on `Dismiss`, on
 * `Tell the session`, or once none of its sessions is left.
 */

/** How many runs are read when the plugin starts: what `Runs.changes` gives after. */
const RUNS_AT_START = 500

/** The file of the drifts, in the plugin's data. */
const DRIFT_FILE = "drift.json"

export interface Works {
  /** The work on `issue` now. */
  readonly of: (issue: Pick<Issue, "id" | "key" | "branchName">) => Effect.Effect<Work>
  /** The drift of the issue `id` now, its states found in `states`; `null` when none. */
  readonly driftOf: (id: string, states: ReadonlyMap<string, IssueState>) => Drift | null
  /** How many issues changed under an agent, now. */
  readonly drifted: () => number
  /**
   * The ids of the issues that may need me now: something waits for me on them, they changed under
   * an agent, or a target linked to them is ready to merge. `stepOf` says which do.
   */
  readonly mayNeedMe: Effect.Effect<ReadonlySet<string>>
  /**
   * The ids of the issues Daive does something on: runs on them, or targets linked to them. Only
   * those may have a gap (`gapOf`).
   */
  readonly touched: Effect.Effect<ReadonlySet<string>>
  /** At once, then after each change of the runs, the sessions, the links or the drifts. */
  readonly changes: Stream.Stream<void>
  /**
   * What a live read of the copy changed, not by Daive: each issue an agent works on now, whose
   * state, assignee, title, description or priority moved, is kept as drifted. Gives those, with
   * the fields that moved in this read, for the plugin to tell.
   */
  readonly changed: (
    changes: ReadonlyArray<{ readonly before: Issue; readonly after: Issue }>,
    at: number,
  ) => Effect.Effect<
    ReadonlyArray<{ readonly after: Issue; readonly fields: ReadonlyArray<DriftField> }>
  >
  /** Takes the drifts of these issues away. */
  readonly dismiss: (ids: ReadonlyArray<string>) => Effect.Effect<void>
}

export const makeWorks: Effect.Effect<
  Works,
  FileTooNew,
  Runs | Sessions | Catalog | PluginFiles | Scope.Scope
> = Effect.gen(function* () {
  const runs = yield* Runs
  const sessions = yield* Sessions
  const catalog = yield* Catalog
  const files = yield* PluginFiles
  const file = yield* files.file(DRIFT_FILE, {
    schema: DriftFile,
    version: 1,
    empty: EMPTY_DRIFT,
  })

  const latestRuns = yield* Ref.make<ReadonlyArray<RunSummary>>(
    yield* runs.list({ limit: RUNS_AT_START }),
  )
  const latestSessions = yield* Ref.make<ReadonlyArray<SessionSummary>>(yield* sessions.list)
  /** The runs of sessions still under way that left the last 500, read one by one. */
  const older = yield* Ref.make<ReadonlyMap<string, RunSummary>>(new Map())
  const linked = yield* Ref.make<ReadonlyMap<string, ReadonlyArray<LinkedEnd>>>(new Map())
  const drifts = yield* Ref.make<ReadonlyArray<DriftEntry>>((yield* file.read).items)
  const version = yield* SubscriptionRef.make(0)
  const bump = SubscriptionRef.update(version, (n) => n + 1)

  // Built again only when something changed: the list asks it for every issue it shows.
  let index: { readonly at: number; readonly value: WorkIndex } | null = null
  const indexNow = Effect.gen(function* () {
    const at = yield* SubscriptionRef.get(version)
    if (index !== null && index.at === at) return index.value
    const value = workIndexOf(
      [...(yield* Ref.get(latestRuns)), ...(yield* Ref.get(older)).values()],
      yield* Ref.get(latestSessions),
    )
    index = { at, value }
    return value
  })

  const saveDrifts = (items: ReadonlyArray<DriftEntry>) =>
    Effect.gen(function* () {
      yield* Ref.set(drifts, items)
      yield* file.write({ version: 1, items })
      yield* bump
    })

  /** The runs of live sessions that left the last 500, read again; a drift with no session left goes. */
  const settle = Effect.gen(function* () {
    const all = yield* Ref.get(latestSessions)
    const known = [...(yield* Ref.get(latestRuns)), ...(yield* Ref.get(older)).values()]
    const read = new Map<string, RunSummary>()
    for (const id of missingRunsOf(known, all)) {
      const run = yield* runs.get(id).pipe(Effect.option)
      if (run._tag === "Some") read.set(id, run.value)
    }
    const wanted = new Set(all.flatMap((session) => (session.run === null ? [] : [session.run])))
    yield* Ref.update(older, (held) => {
      const kept = new Map([...held].filter(([id]) => wanted.has(id)))
      for (const [id, run] of read) kept.set(id, run)
      return kept
    })
    const alive = new Set(all.map((session) => session.id))
    const held = yield* Ref.get(drifts)
    const left = stillWorked(held, alive)
    if (left.length !== held.length) yield* saveDrifts(left)
  })

  yield* settle
  yield* runs.changes.pipe(
    Stream.runForEach((all) =>
      Effect.gen(function* () {
        yield* Ref.set(latestRuns, all)
        yield* settle
        yield* bump
      }),
    ),
    Effect.forkScoped,
  )
  yield* sessions.changes.pipe(
    Stream.runForEach((all) =>
      Effect.gen(function* () {
        yield* Ref.set(latestSessions, all)
        yield* settle
        yield* bump
      }),
    ),
    Effect.forkScoped,
  )
  yield* catalog.linkedOf(ISSUE_KIND).pipe(
    Stream.runForEach((ends) => Effect.andThen(Ref.set(linked, ends), bump)),
    Effect.forkScoped,
  )

  const of = (issue: Pick<Issue, "id" | "key" | "branchName">) =>
    Effect.map(indexNow, (value) => workOf(issue, value, Ref.getUnsafe(linked).get(issue.id) ?? []))

  return {
    of,
    driftOf: (id, states) => {
      const entry = Ref.getUnsafe(drifts).find((one) => one.id === id)
      return entry === undefined ? null : driftOfEntry(entry, states)
    },
    drifted: () => Ref.getUnsafe(drifts).length,
    mayNeedMe: Effect.map(indexNow, (value) => {
      const ids = new Set(Ref.getUnsafe(drifts).map((one) => one.id))
      for (const one of value.activity.values()) {
        if (one.target.kind === ISSUE_KIND && one.activity === "waiting") ids.add(one.target.id)
      }
      for (const [id, ends] of Ref.getUnsafe(linked)) {
        if (ends.some((end) => end.traits.includes("readyToMerge"))) ids.add(id)
      }
      return ids
    }),
    touched: Effect.map(indexNow, (value) => {
      const ids = new Set(value.runs.keys())
      for (const one of value.activity.values()) {
        if (one.target.kind === ISSUE_KIND) ids.add(one.target.id)
      }
      for (const [id, ends] of Ref.getUnsafe(linked)) {
        if (ends.length > 0) ids.add(id)
      }
      return ids
    }),
    changes: SubscriptionRef.changes(version).pipe(
      Stream.debounce("50 millis"),
      Stream.mapEffect(() => Effect.asVoid(indexNow)),
    ),
    changed: Effect.fn("linear.Works.changed")(function* (changes, at) {
      const value = yield* indexNow
      let items = yield* Ref.get(drifts)
      const told: Array<{ readonly after: Issue; readonly fields: ReadonlyArray<DriftField> }> = []
      for (const { before, after } of changes) {
        const sessions = agentSessionsOf(after.id, value)
        if (sessions.length === 0) continue
        const fields = driftOf(before, after)
        if (fields.length === 0) continue
        items = withDrift(items, { before, after, fields, sessions, at })
        told.push({ after, fields })
      }
      if (items !== (yield* Ref.get(drifts))) yield* saveDrifts(items)
      return told
    }),
    dismiss: Effect.fn("linear.Works.dismiss")(function* (ids) {
      const held = yield* Ref.get(drifts)
      const left = held.filter((one) => !ids.includes(one.id))
      if (left.length !== held.length) yield* saveDrifts(left)
    }),
  }
})
