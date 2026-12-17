import { type EventName, FINISHED_PIPELINE_STATUSES } from "../../shared/events.ts"
import { type MergeRequest, type PipelineStatus, type Role, VIEW_IDS } from "../../shared/model.ts"
import { referenceOf } from "../../shared/reference.ts"
import { type Activity, NO_ACTIVITY } from "./activity.ts"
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
  /** Its head commit; `null` when unknown. Another one is a push. */
  readonly sha: string | null
}

/**
 * The states of a merge request, its stages read with the settings of now; `sha` its head commit,
 * which its row keeps beside it.
 */
export const baselineItemOf = (
  mr: MergeRequest,
  settings: StageSettings,
  sha: string | null = null,
): BaselineItem => ({
  reference: referenceOf(mr),
  role: mr.role,
  stages: stagesOf(mr, settings),
  pipeline: mr.pipeline,
  pipelineUrl: mr.pipelineUrl,
  hasConflicts: mr.hasConflicts,
  approved: mr.approved,
  threads: mr.othersThreads,
  sha,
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
  /**
   * What names this occurrence when the change itself knows it (the newest reply, the commits
   * pushed), whichever instance tells it.
   */
  readonly occurrence?: string
}

/** What became of a merge request that left: read from its row, or asked of GitLab. */
export type Departure = "merged" | "closed" | "opened" | "unknown"

const isFinished = (status: PipelineStatus) =>
  (FINISHED_PIPELINE_STATUSES as ReadonlyArray<string>).includes(status)

/**
 * What changed from `before` to `after`, for the merge requests in both or in `after` alone,
 * then those of `before` that left, by what became of them (`departures`).
 *
 * By role: mine tell their pipeline, stages, conflicts, threads and approval; those I review that
 * they are to review; both a pipeline that finished (another status, or another run, that is
 * done), and a departure. Someone else's, which only a view of mine shows, tells nothing. What the discussions say (`activity`, by id) tells, on mine, a reply in any thread and
 * a push by someone else; on those I review, a reply in a thread I opened or wrote in, and a push
 * unless GitLab says it was mine or a service account's.
 */
export const changesBetween = (
  before: Baseline,
  after: Baseline,
  departures: Readonly<Record<string, Departure>>,
  activity: Readonly<Record<string, Activity>> = {},
): ReadonlyArray<Change> => {
  const changes: Array<Change> = []
  const add = (
    id: string,
    item: BaselineItem,
    name: EventName,
    state: Change["state"] = {},
    occurrence?: string,
  ) =>
    changes.push({
      id,
      reference: item.reference,
      name,
      state,
      ...(occurrence === undefined ? {} : { occurrence }),
    })

  /** One notice per merge request for its replies, however many threads got some. */
  const replied = (id: string, now: BaselineItem, mineOnly: boolean) => {
    const replies = (activity[id] ?? NO_ACTIVITY).replies.filter((one) => !mineOnly || one.mine)
    const [first] = replies
    if (first === undefined) return
    add(
      id,
      now,
      "threadReplied",
      {
        discussion: first.discussion,
        threads: replies.length,
        count: replies.reduce((sum, one) => sum + one.count, 0),
      },
      String(Math.max(...replies.map((one) => one.lastNote))),
    )
  }

  /** A push, told when `tells` accepts who GitLab says pushed (none when it does not say yet). */
  const pushed = (
    id: string,
    was: BaselineItem,
    now: BaselineItem,
    tells: (pushes: Activity["pushes"]) => boolean,
  ) => {
    if (was.sha === null || now.sha === null || was.sha === now.sha) return
    const pushes = (activity[id] ?? NO_ACTIVITY).pushes
    if (!tells(pushes)) return
    add(
      id,
      now,
      "commitsPushed",
      {
        from: shortSha(was.sha),
        to: shortSha(now.sha),
        ...(pushes.length === 0
          ? {}
          : { commits: pushes.reduce((sum, one) => sum + one.commits, 0) }),
      },
      `${was.sha}..${now.sha}`,
    )
  }

  for (const [id, now] of Object.entries(after)) {
    const was = before[id]
    if (
      was !== undefined &&
      now.role !== "other" &&
      isFinished(now.pipeline) &&
      (now.pipeline !== was.pipeline || now.pipelineUrl !== was.pipelineUrl)
    ) {
      // Its run and status name it, alike for every instance that reads it; without a link to
      // the run, the read that saw it does.
      add(
        id,
        now,
        "pipelineFinished",
        { pipeline: now.pipeline },
        now.pipelineUrl === null ? undefined : `${now.pipelineUrl}:${now.pipeline}`,
      )
    }
    if (now.role === "review") {
      const wasToReview = was?.role === "review" && was.stages.includes("toReview")
      if (now.stages.includes("toReview") && !wasToReview) add(id, now, "toReview")
      if (was?.role !== "review") continue
      replied(id, now, true)
      // The author pushed: I may look again. Not when GitLab says it was me or a bot.
      pushed(
        id,
        was,
        now,
        (pushes) => pushes.length === 0 || pushes.some((one) => one.by === "other"),
      )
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
    replied(id, now, false)
    // Mine: only a push GitLab says someone else made; mine are no news.
    pushed(id, was, now, (pushes) => pushes.some((one) => one.by === "other"))
  }

  for (const [id, was] of Object.entries(before)) {
    if (Object.hasOwn(after, id) || was.role === "other") continue
    const departure = departures[id]
    if (departure === "merged" || departure === "closed") add(id, was, departure)
  }
  return changes
}

/** A commit's short form, as GitLab shows it. */
export const shortSha = (sha: string): string => sha.slice(0, 8)

/** The fixed views, for whoever needs their ids in order. */
export { VIEW_IDS }
