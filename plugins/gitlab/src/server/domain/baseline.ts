import type { EventName } from "../../shared/events.ts"
import { type MergeRequest, type PipelineStatus, type Role, VIEW_IDS } from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import { type StageSettings, stagesOf } from "./stages.ts"

/**
 * What tells a change of a merge request: references and states only, never a title or a
 * description. The store gives a row before and after a read (`KindChanges`); their states, set
 * side by side here, give the events and the notices. Pure.
 */
export interface BaselineItem {
  readonly reference: string
  readonly role: Role
  readonly stages: ReadonlyArray<string>
  readonly pipeline: PipelineStatus
  /** The link of the head pipeline: another one is another run, and its failure is news again. */
  readonly pipelineUrl: string | null
  readonly hasConflicts: boolean
  readonly approved: boolean
  /** Resolvable threads someone else started, neither me nor a service account. */
  readonly threads: number
}

/** The states of a merge request, its stages read with the settings of now. */
export const baselineItemOf = (mr: MergeRequest, settings: StageSettings): BaselineItem => ({
  reference: referenceOf(mr),
  role: mr.role,
  stages: stagesOf(mr, settings),
  pipeline: mr.pipeline,
  pipelineUrl: mr.pipelineUrl,
  hasConflicts: mr.hasConflicts,
  approved: mr.approved,
  threads: mr.othersThreads,
})

/** The states of several merge requests, by id. */
export type Baseline = Readonly<Record<string, BaselineItem>>

export const baselineOf = (
  mergeRequests: ReadonlyArray<MergeRequest>,
  settings: StageSettings,
): Baseline => Object.fromEntries(mergeRequests.map((mr) => [mr.id, baselineItemOf(mr, settings)]))

/** A change between two baselines: what happened to which merge request, states only. */
export interface Change {
  readonly id: string
  readonly reference: string
  readonly name: EventName
  readonly state: Readonly<Record<string, string | number | boolean>>
}

/** What became of a merge request that left: read from its row, or asked of GitLab. */
export type Departure = "merged" | "closed" | "opened" | "unknown"

/**
 * What changed from `before` to `after`, for the merge requests in both or in `after` alone,
 * then those of `before` that left, by what became of them (`departures`).
 *
 * By role: mine tell their pipeline, stages, conflicts, threads and approval; those I review that
 * they are to review; both a departure. Someone else's, which only a view of mine shows, tells
 * nothing.
 */
export const changesBetween = (
  before: Baseline,
  after: Baseline,
  departures: Readonly<Record<string, Departure>>,
): ReadonlyArray<Change> => {
  const changes: Array<Change> = []
  const add = (id: string, item: BaselineItem, name: EventName, state: Change["state"] = {}) =>
    changes.push({ id, reference: item.reference, name, state })

  for (const [id, now] of Object.entries(after)) {
    const was = before[id]
    if (now.role === "review") {
      const wasToReview = was?.role === "review" && was.stages.includes("toReview")
      if (now.stages.includes("toReview") && !wasToReview) add(id, now, "toReview")
      continue
    }
    if (was === undefined || now.role !== "mine" || was.role !== "mine") continue
    const newRun = now.pipelineUrl !== was.pipelineUrl
    if (now.pipeline === "failed" && (was.pipeline !== "failed" || newRun)) {
      add(id, now, "pipelineFailed", { pipeline: now.pipeline })
    }
    if (now.pipeline === "success" && was.pipeline === "failed") {
      add(id, now, "pipelinePassed", { pipeline: now.pipeline })
    }
    if (now.stages.includes("ready") && !was.stages.includes("ready")) add(id, now, "ready")
    if (now.hasConflicts && !was.hasConflicts) add(id, now, "conflicts")
    if (now.threads > was.threads) {
      add(id, now, "newThreads", { count: now.threads - was.threads })
    }
    if (now.approved && !was.approved) add(id, now, "approved")
  }

  for (const [id, was] of Object.entries(before)) {
    if (Object.hasOwn(after, id) || was.role === "other") continue
    const departure = departures[id]
    if (departure === "merged" || departure === "closed") add(id, was, departure)
  }
  return changes
}

/** The fixed views, for whoever needs their ids in order. */
export { VIEW_IDS }
