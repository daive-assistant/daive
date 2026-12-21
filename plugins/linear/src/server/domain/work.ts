import {
  type ActivitySession,
  activityOf,
  type LinkedEnd,
  type RunSummary,
  type SessionSummary,
  type TargetActivity,
  targetKey,
} from "@daive/sdk/contracts"
import { branchNames, ISSUE_KIND, type Issue, type Work } from "../../shared/index.ts"
import { lastRunBranch } from "./folder.ts"

/**
 * What Daive does on the issues, from the runs and the sessions as the core gives them: pure. A run
 * counts for the issues among its targets; a session for its run's. A session I opened by hand in
 * a worktree counts by its branch: the issue is started, not worked on.
 */

/** A session no longer under way: it failed or was interrupted. */
const STOPPED: ReadonlyArray<SessionSummary["status"]> = ["failed", "interrupted"]

/** What the work of every issue is read from, built once per change of the runs or the sessions. */
export interface WorkIndex {
  /** By `targetKey`. */
  readonly activity: ReadonlyMap<string, TargetActivity>
  /** The runs on each issue, by its id. */
  readonly runs: ReadonlyMap<string, ReadonlyArray<RunSummary>>
  /** The sessions each run opened, most recent first, by the run's id. */
  readonly sessionsOfRun: ReadonlyMap<string, ReadonlyArray<SessionSummary>>
  /** The sessions opened by hand in a worktree. */
  readonly byHand: ReadonlyArray<SessionSummary>
  /** Every session's id: those that exist. */
  readonly sessions: ReadonlySet<string>
}

/** The ids of the issues among a run's targets. */
const issuesOfRun = (run: RunSummary): ReadonlyArray<string> => [
  ...new Set(
    Object.values(run.targets).flatMap((refs) =>
      refs.filter((ref) => ref.kind === ISSUE_KIND).map((ref) => ref.id),
    ),
  ),
]

/**
 * The index of `runs` and `sessions`. A queued run that nothing of mine holds is `running` for the
 * core's activity, which does not see the gate's reasons: here it is `held`, its reason unknown
 * (`Waits for its turn`), as long as nothing of it works or waits.
 */
export const workIndexOf = (
  runs: ReadonlyArray<RunSummary>,
  sessions: ReadonlyArray<SessionSummary>,
): WorkIndex => {
  const byRun = new Map<string, Array<SessionSummary>>()
  const byHand: Array<SessionSummary> = []
  for (const session of sessions.toSorted((a, b) => b.createdAt - a.createdAt)) {
    if (session.run === null) {
      if (session.worktree !== null) byHand.push(session)
      continue
    }
    const held = byRun.get(session.run)
    if (held === undefined) byRun.set(session.run, [session])
    else held.push(session)
  }
  const onIssue = new Map<string, Array<RunSummary>>()
  for (const run of runs) {
    for (const id of issuesOfRun(run)) {
      const held = onIssue.get(id)
      if (held === undefined) onIssue.set(id, [run])
      else held.push(run)
    }
  }
  const byId = new Map(runs.map((run) => [run.id, run]))
  const counted: ReadonlyArray<ActivitySession> = sessions
  const activity = new Map(
    [...activityOf(runs, counted)].map(([key, one]): [string, TargetActivity] => {
      const queued =
        one.activity === "running" &&
        one.sessions.length === 0 &&
        one.runs.length > 0 &&
        one.runs.every((id) => byId.get(id)?.status === "queued")
      return [key, queued ? { ...one, activity: "held", reason: null } : one]
    }),
  )
  return {
    activity,
    runs: onIssue,
    sessionsOfRun: byRun,
    byHand,
    sessions: new Set(sessions.map((session) => session.id)),
  }
}

/** The work on `issue`: its activity, its runs' sessions, its branch here, its linked ends. */
export const workOf = (
  issue: Pick<Issue, "id" | "key" | "branchName">,
  index: WorkIndex,
  ends: ReadonlyArray<LinkedEnd>,
): Work => {
  const runs = index.runs.get(issue.id) ?? []
  const sessions = runs
    .flatMap((run) => index.sessionsOfRun.get(run.id) ?? [])
    .toSorted((a, b) => b.createdAt - a.createdAt)
  const named = issue.branchName === "" ? null : issue.branchName
  const byHand = index.byHand.find(
    (session) =>
      session.worktree !== null && branchNames(session.worktree.branch, issue.key, named),
  )
  return {
    activity: index.activity.get(targetKey({ kind: ISSUE_KIND, id: issue.id })) ?? null,
    sessions: sessions.map((session) => ({
      id: session.id,
      title: session.title,
      status: session.status,
    })),
    branch: lastRunBranch(runs) ?? byHand?.worktree?.branch ?? null,
    ends,
  }
}

/**
 * The sessions under which an agent works on the issue `id`: opened by a run on it, still there
 * and not stopped. Empty: no agent works on it.
 */
export const agentSessionsOf = (id: string, index: WorkIndex): ReadonlyArray<string> =>
  (index.runs.get(id) ?? [])
    .flatMap((run) => index.sessionsOfRun.get(run.id) ?? [])
    .filter((session) => !STOPPED.includes(session.status))
    .map((session) => session.id)

/**
 * The runs `sessions` were opened by that `runs` does not hold (the core gives a plugin its last 500
 * runs): those of the sessions still under way, to be read one by one.
 */
export const missingRunsOf = (
  runs: ReadonlyArray<RunSummary>,
  sessions: ReadonlyArray<SessionSummary>,
): ReadonlyArray<string> => {
  const known = new Set(runs.map((run) => run.id))
  return [
    ...new Set(
      sessions.flatMap((session) =>
        session.run !== null && !known.has(session.run) && !STOPPED.includes(session.status)
          ? [session.run]
          : [],
      ),
    ),
  ]
}
