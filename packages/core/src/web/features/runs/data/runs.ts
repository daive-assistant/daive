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
} from "@daive/sdk/web"
import { Effect, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { badgeOf } from "../model/runsModel.ts"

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

/** The runs, once read; empty before. */
const knownRunsAtom = Atom.make((get): ReadonlyArray<RunSummary> => {
  const result = get(runsAtom)
  return AsyncResult.isSuccess(result) ? result.value : []
})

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

/** The runs a run launched as its steps (`RunFilter.parent`). */
export const childRunsAtom = Atom.family((parent: string) =>
  watchAtom(DaiveClient, "WatchRuns", { parent, limit: RUNS_FOLLOWED }),
)

/**
 * What the step tree of the run `id` reads: its own steps, followed by parent, and every run the
 * list follows (the steps of its steps, found by their `parent`).
 */
export const stepRunsAtom = Atom.family((id: string) =>
  Atom.make((get): AsyncResult.AsyncResult<ReadonlyArray<RunSummary>, unknown> => {
    const children = get(childRunsAtom(id))
    if (!AsyncResult.isSuccess(children)) return children
    return AsyncResult.success([...children.value, ...get(knownRunsAtom)])
  }),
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
export const resumeRunAtom = DaiveClient.mutation("ResumeRun")
export const pauseRunAtom = DaiveClient.mutation("PauseRun")
export const abandonRunAtom = DaiveClient.mutation("AbandonRun")
export const dismissRunAtom = DaiveClient.mutation("DismissRun")
/** My answer to a write that waits for my yes (`Wait.Confirm`). */
export const answerWaitAtom = DaiveClient.mutation("AnswerWait")
