import {
  type ActivitySession,
  activityOf,
  admit,
  type HoldReason,
  type LogChunk,
  RunSummary,
  sessionSummaryOf,
  type TargetActivity,
  type TargetRef,
  targetKey,
} from "@daive/sdk/contracts"
import { serverNow } from "@daive/sdk/ui"
import {
  DaiveClient,
  heldSessionsAtom,
  keepById,
  type NavBadge,
  reconnecting,
  watchAtom,
  watchStream,
  workAtom,
  workChildrenAtom,
} from "@daive/sdk/web"
import { Effect, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { badgeOf, progressOf, type RunProgress } from "../model/runsModel.ts"
import { queueAtom } from "./queue.ts"

/** How many runs the lists follow. */
export const RUNS_FOLLOWED = 500

/** A list of runs, each run that did not change kept as the very object it was. */
const keepRuns = keepById(RunSummary)

/** The runs of the list page, the newest first: one subscription across pages. */
export const runsAtom = watchAtom(
  DaiveClient,
  "WatchRuns",
  { limit: RUNS_FOLLOWED },
  { keep: keepRuns },
).pipe(Atom.keepAlive)

/**
 * The sidebar's count: the top runs under way or waiting for me, as the list counts them; in the
 * waiting tone while one waits for me.
 */
export const runsBadgeAtom = Atom.make((get): NavBadge | null => {
  const result = get(runsAtom)
  if (!AsyncResult.isSuccess(result)) return null
  const badge = badgeOf(result.value)
  return badge === null ? null : { count: badge.count, tone: badge.waiting ? "waiting" : "neutral" }
})

/** The runs under way that ask nothing of me: a `waiting` run on the world is busy. */
const busyRunsAtom = watchAtom(
  DaiveClient,
  "WatchRuns",
  {
    status: ["queued", "preparing", "running", "waiting"],
    waitingForMe: false,
    limit: RUNS_FOLLOWED,
  },
  { keep: keepRuns },
).pipe(Atom.keepAlive)

/** The runs that wait for me. */
export const waitingRunsAtom = watchAtom(
  DaiveClient,
  "WatchRuns",
  { waitingForMe: true, limit: RUNS_FOLLOWED },
  { keep: keepRuns },
).pipe(Atom.keepAlive)

/** How many runs launched from one session its cards and its chip follow. */
export const SESSION_RUNS_FOLLOWED = 200

/**
 * The runs launched from the session `session` (`LaunchedBy.Session`), followed: what its launch
 * cards show, each run as it changes.
 */
export const sessionRunsAtom = Atom.family((session: string) =>
  watchAtom(
    DaiveClient,
    "WatchRuns",
    { session, limit: SESSION_RUNS_FOLLOWED },
    { keep: keepRuns },
  ),
)

const sameSessions = (a: ReadonlyArray<ActivitySession>, b: ReadonlyArray<ActivitySession>) =>
  a.length === b.length &&
  a.every((one, index) => {
    const other = b[index]
    return (
      other !== undefined &&
      one.id === other.id &&
      one.run === other.run &&
      one.status === other.status &&
      one.waitingFor?._tag === other.waitingFor?._tag &&
      one.confirm === other.confirm &&
      one.createdAt === other.createdAt
    )
  })

/**
 * The sessions a run opened that work or wait, as their rows show them (`SessionSummary`): changed
 * only when one of them starts, stops or waits on something else, not at each word Claude writes.
 */
const runSessionsAtom = Atom.make((get): ReadonlyArray<ActivitySession> => {
  const sessions = get(heldSessionsAtom)
  if (!AsyncResult.isSuccess(sessions)) return []
  return sessions.value
    .filter((one) => one.run !== null && (one.status === "running" || one.status === "waiting"))
    .map(sessionSummaryOf)
}).pipe(Atom.withEquality(sameSessions))

/** Why each queued run waits, as the queue's page reads it (`admit`), played when the queue moves. */
const heldReasonsAtom = Atom.make((get): ReadonlyMap<string, ReadonlyArray<HoldReason>> => {
  const queue = get(queueAtom)
  return AsyncResult.isSuccess(queue) ? admit(queue.value.state, serverNow()).held : new Map()
})

/**
 * What Daive does on each target now, by `targetKey`: the runs under way and those that wait for me,
 * the latest runs (the run of a session ended once its first message left: its live session keeps
 * its target busy), the sessions those runs opened, and why the queue holds a run.
 */
export const activityAtom = Atom.make((get): ReadonlyMap<string, TargetActivity> => {
  const runs = [get(runsAtom), get(busyRunsAtom), get(waitingRunsAtom)].flatMap((result) =>
    AsyncResult.isSuccess(result) ? result.value : [],
  )
  const latest = new Map<string, RunSummary>()
  for (const run of runs) {
    const known = latest.get(run.id)
    if (known === undefined || known.updatedAt < run.updatedAt) latest.set(run.id, run)
  }
  return activityOf([...latest.values()], get(runSessionsAtom), get(heldReasonsAtom))
})

const sameActivity = (a: TargetActivity | undefined, b: TargetActivity | undefined) =>
  a === b || (a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b))

/** What Daive does on one target now; `undefined` when nothing runs on it. */
export const targetActivityAtom = Atom.family((key: string) =>
  Atom.make((get): TargetActivity | undefined => get(activityAtom).get(key)).pipe(
    Atom.withEquality(sameActivity),
  ),
)

/** The key of `targetActivityAtom` for a target. */
export const activityKey = (target: TargetRef): string => targetKey(target)

/** How far the run `id` went: what it started directly, done, waiting, and in all; `null` when nothing. */
export const runProgressAtom = Atom.family((id: string) =>
  Atom.make((get): RunProgress | null => {
    const root = { _tag: "Run", id } as const
    const [top] = get(workChildrenAtom(root, null))
    if (top === undefined) return null
    const result = get(workAtom(root))
    if (!AsyncResult.isSuccess(result)) return null
    return progressOf(get(workChildrenAtom(root, top)).map((child) => result.value.get(child)))
  }).pipe(
    Atom.withEquality(
      (a: RunProgress | null, b: RunProgress | null) =>
        a === b ||
        (a !== null &&
          b !== null &&
          a.done === b.done &&
          a.total === b.total &&
          a.waiting === b.waiting),
    ),
  ),
)

/** A run's log: read from the start on every subscription, then followed. */
export const runLogAtom = Atom.family((id: string) =>
  DaiveClient.runtime.atom(
    reconnecting(
      watchStream(DaiveClient, "WatchRunLog", { id, from: 0 }).pipe(
        Stream.scan(
          () => "",
          (text: string, chunk: LogChunk) => text + chunk.text,
        ),
      ),
    ),
  ),
)

/** What a dry run and its steps held, in the order held: followed. */
export const wouldDosAtom = Atom.family((run: string) =>
  watchAtom(DaiveClient, "WatchWouldDos", { run }),
)

/** The key of `ranHereAtom` for a target. */
export const ranHereKey = (target: TargetRef): string => JSON.stringify([target.kind, target.id])

/** What ran on a target; read again whenever a run changes. */
export const ranHereAtom = Atom.family((key: string) =>
  DaiveClient.runtime.atom((get) => {
    get(runsAtom)
    const [kind = "", id = ""] = JSON.parse(key) as [string, string]
    return Effect.gen(function* () {
      const client = yield* DaiveClient
      return yield* client("ListRanHere", { target: { kind, id } })
    })
  }),
)

/** What a session works on, as its run and their links say, followed. */
export const sessionTargetsAtom = Atom.family((session: string) =>
  watchAtom(DaiveClient, "WatchSessionTargets", { session }),
)

/** The targets linked to a workspace, one section per kind, followed. */
export const relatedTargetsAtom = Atom.family((workspace: string) =>
  watchAtom(DaiveClient, "WatchRelatedTargets", { workspace }),
)

export const stopRunAtom = DaiveClient.mutation("StopRun")
/** Stops a node of the tree of work: a run, a session's turn, a task, my command. */
export const stopWorkAtom = DaiveClient.mutation("StopWork")
export const resumeRunAtom = DaiveClient.mutation("ResumeRun")
export const pauseRunAtom = DaiveClient.mutation("PauseRun")
export const abandonRunAtom = DaiveClient.mutation("AbandonRun")
export const dismissRunAtom = DaiveClient.mutation("DismissRun")
/** My answer to a write that waits for my yes (`Wait.Confirm`). */
export const answerWaitAtom = DaiveClient.mutation("AnswerWait")
