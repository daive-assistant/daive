import {
  activityOf,
  type LogChunk,
  RunSummary,
  type TargetActivity,
  type TargetRef,
  targetKey,
} from "@daive/sdk/contracts"
import {
  DaiveClient,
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

/** What Daive does on each target now, by `targetKey`: the two subscriptions above, merged. */
export const activityAtom = Atom.make((get): ReadonlyMap<string, TargetActivity> => {
  const busy = get(busyRunsAtom)
  const waiting = get(waitingRunsAtom)
  const runs = [
    ...(AsyncResult.isSuccess(busy) ? busy.value : []),
    ...(AsyncResult.isSuccess(waiting) ? waiting.value : []),
  ]
  return activityOf([...new Map(runs.map((run) => [run.id, run])).values()])
})

/** What Daive does on one target now; `undefined` when nothing runs on it. */
export const targetActivityAtom = Atom.family((key: string) =>
  Atom.make((get): TargetActivity | undefined => get(activityAtom).get(key)),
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
