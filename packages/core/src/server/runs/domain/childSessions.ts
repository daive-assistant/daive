import type { Run, RunStatus } from "@daive/sdk/contracts"
import { rootOf } from "./runEvents.ts"

/**
 * The statuses a run never leaves: `succeeded` and `cancelled`. Not `failed`, which its kind may
 * resume (in its session, or with its interrupted steps).
 */
const OVER: ReadonlyArray<RunStatus> = ["succeeded", "cancelled"]

/** Whether `run` is over for good. */
const isOver = (run: Run): boolean => OVER.includes(run.status)

/** The roots of the runs that went over for good from `before` to `after`, once each. */
export const rootsOver = (
  before: ReadonlyMap<string, Run>,
  after: ReadonlyMap<string, Run>,
): ReadonlyArray<string> => {
  const roots = new Set<string>()
  for (const run of after.values()) {
    const was = before.get(run.id)
    if (isOver(run) && was !== undefined && !isOver(was)) roots.add(rootOf(after, run))
  }
  return [...roots]
}

/**
 * The sessions to close in the family of the run `root` (a run with no parent) once it is
 * over for good: those of its descendants (its steps, theirs…) that are over too, the oldest run's
 * first. Never one of the root's own (I go on with it), nor one a run of the family still under
 * way, interrupted or failed holds (it may still need it). Nothing while the root is not over.
 */
export const childSessionsToClose = (
  all: ReadonlyMap<string, Run>,
  root: string,
): ReadonlyArray<string> => {
  const top = all.get(root)
  if (top === undefined || top.parent !== null || !isOver(top)) return []
  const family = [...all.values()]
    .filter((run) => run.id !== root && rootOf(all, run) === root)
    .sort((a, b) => a.createdAt - b.createdAt)
  const kept = new Set([
    ...top.sessions,
    ...family.filter((run) => !isOver(run)).flatMap((run) => run.sessions),
  ])
  const closing = family.filter(isOver).flatMap((run) => run.sessions)
  return closing.filter((session, i) => !kept.has(session) && closing.indexOf(session) === i)
}
