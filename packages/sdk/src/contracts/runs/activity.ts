import { Schema } from "effect"
import { HoldReason } from "../queue/Queue.ts"
import type { SessionSummary } from "../sessions/Session.ts"
import { TargetRef, targetKey } from "../targets/Target.ts"
import type { RunStatus, RunSummary } from "./Run.ts"

/**
 * What Daive does on a target now, the same for every kind, derived from its runs and the sessions
 * they opened. It is never a stage.
 * - `waiting`: something on it waits for me: a run (`waitingForMe`, or held for my go-ahead), or a
 *   session one of its runs opened that waits for my answer.
 * - `running`: a run on it is queued, preparing or running, or waits on nothing of mine (a kind's
 *   wait `forMe: false`); or a session one of its runs opened works on a turn. The run of a session
 *   ends as soon as its first message is sent: its live session is what keeps the target busy.
 * - `held`: a run on it is queued and the gate holds it for a reason of its own (`reason`).
 *
 * Waiting wins, then running, then held.
 */
export const Activity = Schema.Literals(["running", "waiting", "held"])
export type Activity = typeof Activity.Type

/**
 * What a session that waits asks of me: approval of a tool (`permission`), an answer (`question`),
 * a review of its plan (`plan`), my yes to a write whose card shows what leaves (`confirm`).
 */
export const ActivityWait = Schema.Literals(["permission", "question", "plan", "confirm"])
export type ActivityWait = typeof ActivityWait.Type

export const TargetActivity = Schema.Struct({
  target: TargetRef,
  activity: Activity,
  /** The runs behind it, most recent first: the badge links to the first. */
  runs: Schema.Array(Schema.String),
  /** The sessions behind it (opened by a run on it), most recent first. */
  sessions: Schema.Array(Schema.String),
  /** What the most recent session that waits asks of me; `null` when no session waits. */
  waitingFor: Schema.NullOr(ActivityWait),
  /** Why a run on it waits in the queue (`Approval` when `waiting`), or `null`. */
  reason: Schema.NullOr(HoldReason),
  since: Schema.Number,
})
export type TargetActivity = typeof TargetActivity.Type

/** What `activityOf` reads of a session: its row, never a word of its conversation. */
export type ActivitySession = Pick<
  SessionSummary,
  "id" | "run" | "status" | "waitingFor" | "createdAt"
> & { readonly confirm?: boolean | undefined }

/** Busy when not waiting for me: a `waiting` run that asks nothing of me still works. */
const BUSY: ReadonlyArray<RunStatus> = ["queued", "preparing", "running", "waiting"]

const RANK: Readonly<Record<Activity, number>> = { held: 0, running: 1, waiting: 2 }

/** What one run or one session gives the targets it counts for. */
interface Part {
  readonly activity: Activity
  readonly run: string | null
  readonly session: string | null
  readonly waitingFor: ActivityWait | null
  readonly reason: HoldReason | null
  readonly createdAt: number
  readonly since: number
}

/** The activity a run gives its targets, or `null`. */
const partOfRun = (
  run: RunSummary,
  reasons: ReadonlyArray<HoldReason> | undefined,
): Part | null => {
  const base = { run: run.id, session: null, waitingFor: null, createdAt: run.createdAt }
  const since = run.startedAt ?? run.createdAt
  if (run.waitingForMe) return { ...base, activity: "waiting", reason: null, since }
  if (run.status === "queued") {
    const approval =
      reasons?.find((reason) => reason._tag === "Approval") ??
      (run.hold?.approval === true ? { _tag: "Approval" as const, note: run.hold.note } : undefined)
    if (approval !== undefined) return { ...base, activity: "waiting", reason: approval, since }
    const [first] = reasons ?? []
    if (first !== undefined) return { ...base, activity: "held", reason: first, since }
  }
  return BUSY.includes(run.status) ? { ...base, activity: "running", reason: null, since } : null
}

/** The activity a session gives the targets of its run, or `null` when it neither works nor waits. */
const partOfSession = (session: ActivitySession): Part | null => {
  const base = { run: session.run, session: session.id, reason: null }
  const at = { createdAt: session.createdAt, since: session.createdAt }
  if (session.status === "waiting") {
    const waitingFor: ActivityWait | null =
      session.confirm === true ? "confirm" : (session.waitingFor?._tag ?? null)
    return { ...base, ...at, activity: "waiting", waitingFor }
  }
  return session.status === "running"
    ? { ...base, ...at, activity: "running", waitingFor: null }
    : null
}

const targetsOf = (run: RunSummary): ReadonlyMap<string, TargetRef> =>
  new Map(
    Object.values(run.targets).flatMap((refs) =>
      refs.map((ref): [string, TargetRef] => [targetKey(ref), { kind: ref.kind, id: ref.id }]),
    ),
  )

const unique = (ids: ReadonlyArray<string | null>): ReadonlyArray<string> => [
  ...new Set(ids.filter((id): id is string => id !== null)),
]

/**
 * Pure. Keyed by `targetKey`. A run counts for every target of every role; a session counts for the
 * targets of the run that opened it (`SessionSummary.run`), found in `runs` whatever its status. A
 * target with nothing working, waiting or held on it is absent (no badge). `held`: why the gate
 * holds each queued run (`admit(…).held`); without it, only a run held for my go-ahead is known.
 *
 * The highest activity wins (waiting, then running, then held): `runs` and `sessions` list only
 * what gives it, most recent first (a session's run among the runs), `since` is the earliest of
 * them, `waitingFor` is the most recent waiting session's, and `reason` the most recent held run's.
 */
export const activityOf = (
  runs: ReadonlyArray<RunSummary>,
  sessions: ReadonlyArray<ActivitySession>,
  held?: ReadonlyMap<string, ReadonlyArray<HoldReason>>,
): ReadonlyMap<string, TargetActivity> => {
  const byId = new Map(runs.map((run) => [run.id, run]))
  const found = new Map<string, { target: TargetRef; parts: Array<Part> }>()
  const add = (run: RunSummary, part: Part) => {
    for (const [key, target] of targetsOf(run)) {
      const current = found.get(key)
      const best = current?.parts[0]
      if (current === undefined || best === undefined) {
        found.set(key, { target, parts: [part] })
      } else if (RANK[part.activity] > RANK[best.activity]) {
        current.parts.splice(0, current.parts.length, part)
      } else if (part.activity === best.activity) {
        current.parts.push(part)
      }
    }
  }
  for (const run of runs) {
    const part = partOfRun(run, held?.get(run.id))
    if (part !== null) add(run, part)
  }
  for (const session of sessions) {
    const run = session.run === null ? undefined : byId.get(session.run)
    const part = run === undefined ? null : partOfSession(session)
    if (run !== undefined && part !== null) add(run, part)
  }
  const result = new Map<string, TargetActivity>()
  for (const [key, { target, parts }] of found) {
    const sorted = [...parts].sort((a, b) => b.createdAt - a.createdAt)
    const [first] = sorted
    if (first === undefined) continue
    result.set(key, {
      target,
      activity: first.activity,
      runs: unique(sorted.map((part) => part.run)),
      sessions: unique(sorted.map((part) => part.session)),
      waitingFor: sorted.find((part) => part.waitingFor !== null)?.waitingFor ?? null,
      reason: sorted.find((part) => part.reason !== null)?.reason ?? null,
      since: Math.min(...sorted.map((part) => part.since)),
    })
  }
  return result
}
