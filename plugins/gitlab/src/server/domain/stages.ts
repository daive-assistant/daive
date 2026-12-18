import type { Text } from "@daive/sdk/contracts"
import { GitLabMessages } from "../../messages.ts"
import type { MergeRequest, StageId, StageInfo, ViewId, ViewInfo } from "../../shared/model.ts"

/**
 * The rule table of the stages of a merge request: its order is the order of urgency, its rows
 * give the `StageInfo`s, the docs and `stagesOf`. A stage says where a merge request is in its own
 * life on GitLab.
 *
 * A *block* holds one of my merge requests back whatever its stage (conflicts, a failed pipeline,
 * threads in review); the *stage* is the one place it is in its life. `stagesOf` is its blocks then
 * its stage, in the order of this table.
 */
interface StageRow {
  readonly id: StageId
  readonly tone: StageInfo["tone"]
  readonly attention: boolean
  readonly view: ViewId
  /** Whether it is a block (several may hold at once) rather than the stage. */
  readonly block: boolean
  /** The rule in a sentence, as the stage tabs and the docs show it. */
  readonly rule: (settings: StageSettings) => Text
}

export const STAGE_TABLE: ReadonlyArray<StageRow> = [
  {
    id: "conflicts",
    tone: "danger",
    attention: true,
    view: "mine",
    block: true,
    rule: () => GitLabMessages.text("stage.conflicts.rule"),
  },
  {
    id: "pipelineFailed",
    tone: "danger",
    attention: true,
    view: "mine",
    block: true,
    rule: () => GitLabMessages.text("stage.pipelineFailed.rule"),
  },
  {
    id: "threads",
    tone: "warn",
    attention: true,
    view: "mine",
    block: true,
    rule: () => GitLabMessages.text("stage.threads.rule"),
  },
  {
    id: "ready",
    tone: "ok",
    attention: true,
    view: "mine",
    block: false,
    rule: ({ readyLabel }) => GitLabMessages.text("stage.ready.rule", { label: readyLabel }),
  },
  {
    id: "inProgress",
    tone: "neutral",
    attention: false,
    view: "mine",
    block: false,
    rule: ({ readyLabel }) => GitLabMessages.text("stage.inProgress.rule", { label: readyLabel }),
  },
  {
    id: "awaitingReview",
    tone: "neutral",
    attention: false,
    view: "mine",
    block: false,
    rule: ({ readyLabel }) =>
      GitLabMessages.text("stage.awaitingReview.rule", { label: readyLabel }),
  },
  {
    id: "inReview",
    tone: "warn",
    attention: false,
    view: "mine",
    block: false,
    rule: () => GitLabMessages.text("stage.inReview.rule"),
  },
  {
    id: "toReview",
    tone: "warn",
    attention: true,
    view: "toReview",
    block: false,
    rule: () => GitLabMessages.text("stage.toReview.rule"),
  },
  {
    id: "reviewing",
    tone: "neutral",
    attention: false,
    view: "toReview",
    block: false,
    rule: () => GitLabMessages.text("stage.reviewing.rule"),
  },
  {
    id: "approved",
    tone: "ok",
    attention: false,
    view: "toReview",
    block: false,
    rule: () => GitLabMessages.text("stage.approved.rule"),
  },
]

/** What the rules read beside the merge request. */
export interface StageSettings {
  /** The label that says a merge request waits for its review (`RFR`). */
  readonly readyLabel: string
}

const hasLabel = (mr: MergeRequest, label: string): boolean =>
  mr.labels.some((one) => one.toLowerCase() === label.toLowerCase())

/** The one stage of a merge request in its life. */
export const stageOf = (mr: MergeRequest, settings: StageSettings): StageId => {
  if (mr.role === "review") {
    if (mr.approvedByMe) return "approved"
    if (mr.myOpenThread) return "reviewing"
    return "toReview"
  }
  if (!hasLabel(mr, settings.readyLabel)) return "inProgress"
  if (
    mr.approved &&
    mr.unresolvedThreads === 0 &&
    !mr.hasConflicts &&
    !mr.draft &&
    mr.pipeline === "success"
  ) {
    return "ready"
  }
  if (mr.unresolvedThreads > 0) return "inReview"
  if (mr.resolvableThreads === 0) return "awaitingReview"
  return mr.humanThread ? "inReview" : "awaitingReview"
}

/** What holds one of my merge requests back, whatever its stage. Others' have none. */
export const blocksOf = (mr: MergeRequest, settings: StageSettings): ReadonlyArray<StageId> => {
  if (mr.role !== "mine") return []
  const blocks: Array<StageId> = []
  if (mr.hasConflicts) blocks.push("conflicts")
  // A canceled or manual pipeline is not a failure.
  if (mr.pipeline === "failed") blocks.push("pipelineFailed")
  if (mr.unresolvedThreads > 0 && stageOf(mr, settings) === "inReview") blocks.push("threads")
  return blocks
}

const ORDER: ReadonlyMap<StageId, number> = new Map(
  STAGE_TABLE.map((row, index) => [row.id, index]),
)

/** Its blocks then its stage, in the order of the table: e.g. `["pipelineFailed", "inProgress"]`. */
export const stagesOf = (mr: MergeRequest, settings: StageSettings): ReadonlyArray<StageId> =>
  [...new Set([...blocksOf(mr, settings), stageOf(mr, settings)])].sort(
    (a, b) => (ORDER.get(a) ?? 0) - (ORDER.get(b) ?? 0),
  )

/** The fixed view a merge request is in; `null` for someone else's that only my views show. */
export const viewOf = (mr: MergeRequest): ViewId | null =>
  mr.role === "mine" ? "mine" : mr.role === "review" ? "toReview" : null

/** The stages, generated from the table, their rules in the words of the settings. */
export const stageInfos = (settings: StageSettings): ReadonlyArray<StageInfo> =>
  STAGE_TABLE.map((row) => ({
    id: row.id,
    label: GitLabMessages.text(`stage.${row.id}`),
    rule: row.rule(settings),
    tone: row.tone,
    attention: row.attention,
    empty: GitLabMessages.text(`stage.${row.id}.empty`),
    block: row.block,
  }))

/** The two fixed views, with their stages from the table. */
export const VIEWS: ReadonlyArray<ViewInfo> = (["mine", "toReview"] as const).map((view) => ({
  id: view,
  label: GitLabMessages.text(`view.${view}`),
  stages: STAGE_TABLE.filter((row) => row.view === view).map((row) => row.id),
  custom: false,
}))
