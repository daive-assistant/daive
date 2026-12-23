import { GitHubMessages } from "../../messages.ts"
import {
  type Issue,
  type IssueStageId,
  type PullRequest,
  type REVIEW_DECISIONS,
  type StageId,
  type StageInfo,
  VIEW_IDS,
  type ViewId,
  type ViewInfo,
} from "../../shared/model.ts"
import { isReady } from "../../shared/ready.ts"

/**
 * The rule table of the stages of a pull request: its order is the order of urgency, its rows
 * give the `StageInfo`s, the docs and `stagesOf`. A stage says where a pull request is in its own
 * life on GitHub.
 *
 * A *block* holds one of my pull requests back whatever its stage (conflicts, a failed check,
 * changes asked for, threads in review); the *stage* is the one place it is in its life. `stagesOf`
 * is its blocks then its stage, in the order of this table.
 */
interface StageRow {
  readonly id: StageId
  readonly tone: StageInfo["tone"]
  readonly attention: boolean
  readonly view: ViewId
  /** Whether it is a block (several may hold at once) rather than the stage. */
  readonly block: boolean
}

export const STAGE_TABLE: ReadonlyArray<StageRow> = [
  { id: "conflicts", tone: "danger", attention: true, view: "mine", block: true },
  { id: "checksFailed", tone: "danger", attention: true, view: "mine", block: true },
  { id: "changesRequested", tone: "warn", attention: true, view: "mine", block: true },
  { id: "threads", tone: "warn", attention: true, view: "mine", block: true },
  { id: "ready", tone: "ok", attention: true, view: "mine", block: false },
  { id: "draft", tone: "neutral", attention: false, view: "mine", block: false },
  { id: "awaitingReview", tone: "neutral", attention: false, view: "mine", block: false },
  { id: "inReview", tone: "warn", attention: false, view: "mine", block: false },
  { id: "toReview", tone: "warn", attention: true, view: "toReview", block: false },
  { id: "reviewing", tone: "neutral", attention: false, view: "toReview", block: false },
  { id: "approved", tone: "ok", attention: false, view: "toReview", block: false },
]

/** The one stage of a pull request in its life. */
export const stageOf = (pr: PullRequest): StageId => {
  if (pr.role === "review") {
    if (pr.askedOfMe) return "toReview"
    return pr.approvedByMe ? "approved" : "reviewing"
  }
  if (pr.draft) return "draft"
  if (isReady(pr)) return "ready"
  return pr.reviewed ? "inReview" : "awaitingReview"
}

/** What holds one of my pull requests back, whatever its stage. Others' have none. */
export const blocksOf = (pr: PullRequest): ReadonlyArray<StageId> => {
  if (pr.role !== "mine") return []
  const blocks: Array<StageId> = []
  if (pr.hasConflicts) blocks.push("conflicts")
  if (pr.checks === "failed") blocks.push("checksFailed")
  if (pr.changesRequestedBy.length > 0) blocks.push("changesRequested")
  if (pr.othersUnresolved > 0) blocks.push("threads")
  return blocks
}

const ORDER: ReadonlyMap<StageId, number> = new Map(
  STAGE_TABLE.map((row, index) => [row.id, index]),
)

/** Its blocks then its stage, in the order of the table: e.g. `["checksFailed", "draft"]`. */
export const stagesOf = (pr: PullRequest): ReadonlyArray<StageId> =>
  [...blocksOf(pr), stageOf(pr)].sort((a, b) => (ORDER.get(a) ?? 0) - (ORDER.get(b) ?? 0))

/** The fixed view a pull request is in; `null` for someone else's that only my views show. */
export const viewOf = (pr: PullRequest): ViewId | null =>
  pr.role === "mine" ? "mine" : pr.role === "review" ? "toReview" : null

/** The stages, generated from the table. */
export const STAGES: ReadonlyArray<StageInfo> = STAGE_TABLE.map((row) => ({
  id: row.id,
  label: GitHubMessages.text(`stage.${row.id}`),
  rule: GitHubMessages.text(`stage.${row.id}.rule`),
  tone: row.tone,
  attention: row.attention,
  empty: GitHubMessages.text(`stage.${row.id}.empty`),
  block: row.block,
}))

/** The two fixed views, with their stages from the table. */
export const VIEWS: ReadonlyArray<ViewInfo> = VIEW_IDS.map((view) => ({
  id: view,
  label: GitHubMessages.text(`view.${view}`),
  stages: STAGE_TABLE.filter((row) => row.view === view).map((row) => row.id),
  custom: false,
}))

/** What its reviews say together: changes asked for hold it back whoever approved. */
export const reviewDecisionOf = (pr: PullRequest): (typeof REVIEW_DECISIONS)[number] => {
  if (pr.changesRequestedBy.length > 0) return "changes_requested"
  return pr.approved ? "approved" : "review_required"
}

/** The stages of an open issue, most urgent first: a closed one is at none. */
export const ISSUE_STAGES = [
  { id: "blocked", tone: "warn" },
  { id: "todo", tone: "neutral" },
  { id: "inProgress", tone: "ok" },
] as const satisfies ReadonlyArray<{ id: IssueStageId; tone: StageInfo["tone"] }>

/** Where an issue is: closed, waiting for another one, being done by a pull request, or to do. */
export const issueStageOf = (issue: Issue): IssueStageId => {
  if (issue.state === "closed") return "closed"
  if (issue.blockedBy.some((one) => one.open)) return "blocked"
  return issue.closedBy.some((one) => one.open) ? "inProgress" : "todo"
}
