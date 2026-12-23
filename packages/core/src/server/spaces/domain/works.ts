import { isEnded, type RunSummary, SPACE_LIMITS, targetKey } from "@daive/sdk/contracts"

/**
 * The runs of a space, no step of another: those that work on one of its targets or produced one,
 * those launched from it (`kept`), those Buddy launched, and those launched from the session of
 * one of these. Those under way first, then those that wait for me, then the last ended. Pure.
 */
export const worksOf = (
  runs: Iterable<RunSummary>,
  space: {
    readonly keys: ReadonlySet<string>
    readonly kept: ReadonlySet<string>
    readonly buddy: string | null
  },
): ReadonlyArray<RunSummary> => {
  const sessions = new Set(space.buddy === null ? [] : [space.buddy])
  const found: Array<RunSummary> = []
  // The oldest first: a run launched from a session comes after the run that opened it.
  for (const run of [...runs].toSorted((a, b) => a.createdAt - b.createdAt)) {
    if (run.parent !== null) continue
    const on = [...Object.values(run.targets).flat(), ...run.produced].some((ref) =>
      space.keys.has(targetKey(ref)),
    )
    const from = run.launchedBy._tag === "Session" && sessions.has(run.launchedBy.session)
    if (!on && !from && !space.kept.has(run.id)) continue
    found.push(run)
    for (const session of run.sessions) sessions.add(session)
  }
  const alive = found.filter((run) => !isEnded(run.status) || run.waitingForMe)
  const ended = found
    .filter((run) => isEnded(run.status) && !run.waitingForMe)
    .toSorted((a, b) => (b.endedAt ?? b.updatedAt) - (a.endedAt ?? a.updatedAt))
    .slice(0, SPACE_LIMITS.endedRuns)
  return [...alive.toReversed(), ...ended]
}
