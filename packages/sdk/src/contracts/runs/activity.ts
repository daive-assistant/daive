import { Schema } from "effect"
import { TargetRef, targetKey } from "../targets/Target.ts"
import type { RunStatus, RunSummary } from "./Run.ts"

/**
 * What Daive does on a target now, the same for every kind, derived from runs only. It is never a
 * stage. `running`: a run on it is queued, preparing or running, or waits on nothing of mine (a
 * kind's wait `forMe: false`). `waiting`: a run on it waits for me (`waitingForMe`). Waiting wins.
 */
export const Activity = Schema.Literals(["running", "waiting"])
export type Activity = typeof Activity.Type

export const TargetActivity = Schema.Struct({
  target: TargetRef,
  activity: Activity,
  /** The runs behind it, most recent first: the badge links to the first. */
  runs: Schema.Array(Schema.String),
  since: Schema.Number,
})
export type TargetActivity = typeof TargetActivity.Type

/** Busy when not waiting for me: a `waiting` run that asks nothing of me still works. */
const BUSY: ReadonlyArray<RunStatus> = ["queued", "preparing", "running", "waiting"]

/** The activity a run gives its targets, or `null`. */
const activityOfRun = (run: RunSummary): Activity | null =>
  run.waitingForMe ? "waiting" : BUSY.includes(run.status) ? "running" : null

/** When a run began counting: its start, else its creation. */
const sinceOf = (run: RunSummary): number => run.startedAt ?? run.createdAt

/**
 * Pure. Keyed by `targetKey`. A run counts for every target of every role; a target with no such
 * run is absent (no badge). Waiting wins over running: `runs` then lists only the waiting ones, most
 * recent first, and `since` is the earliest of them.
 */
export const activityOf = (
  runs: ReadonlyArray<RunSummary>,
): ReadonlyMap<string, TargetActivity> => {
  const found = new Map<
    string,
    { target: TargetRef; activity: Activity; runs: Array<RunSummary> }
  >()
  for (const run of runs) {
    const activity = activityOfRun(run)
    if (activity === null) continue
    const targets = new Map(
      Object.values(run.targets).flatMap((refs) =>
        refs.map((ref): [string, TargetRef] => [targetKey(ref), { kind: ref.kind, id: ref.id }]),
      ),
    )
    for (const [key, target] of targets) {
      const current = found.get(key)
      if (current === undefined || (current.activity === "running" && activity === "waiting")) {
        found.set(key, { target, activity, runs: [run] })
      } else if (current.activity === activity) {
        current.runs.push(run)
      }
    }
  }
  const result = new Map<string, TargetActivity>()
  for (const [key, entry] of found) {
    const sorted = [...entry.runs].sort((a, b) => b.createdAt - a.createdAt)
    result.set(key, {
      target: entry.target,
      activity: entry.activity,
      runs: sorted.map((run) => run.id),
      since: Math.min(...sorted.map(sinceOf)),
    })
  }
  return result
}
