import type { Text } from "@daive/sdk/contracts"
import { GitHubMessages as M } from "../messages.ts"
import type { PullRequest } from "./model.ts"

/**
 * Why a pull request cannot be merged yet, in a few words each: what the list, its page and
 * `read_pull_request` say. GitHub itself says whether it can (`mergeState`, which knows the rules of
 * the branch); what is here names what is missing. None: it is ready. Pure.
 */

/** GitHub's merge states that let it be merged: an optional check may fail (`UNSTABLE`). */
const MERGEABLE: ReadonlyArray<string> = ["CLEAN", "HAS_HOOKS", "UNSTABLE"]

/** A few names in one text: `e2e`, `e2e, unit`, `e2e, unit and 3 more`. */
const some = (names: ReadonlyArray<string>) => {
  const once = [...new Set(names)]
  return { names: once.slice(0, 3).join(", "), more: Math.max(0, once.length - 3) }
}

/** Whose review was asked and is awaited, teams as `org/team`. */
export const awaitedOf = (pr: PullRequest): ReadonlyArray<string> =>
  pr.extras.reviewers.filter((one) => one.state === "awaited").map((one) => one.username)

export const whyNotReady = (pr: PullRequest): ReadonlyArray<Text> => {
  if (pr.state !== "open") return []
  const reasons: Array<Text> = []
  if (pr.draft) reasons.push(M.text("ready.draft"))
  if (pr.hasConflicts) reasons.push(M.text("ready.conflicts", { branch: pr.targetBranch }))
  if (pr.checks === "failed") reasons.push(M.text("ready.failed", some(pr.failedChecks)))
  if (pr.changesRequestedBy.length > 0) {
    reasons.push(M.text("ready.changes", some(pr.changesRequestedBy)))
  }
  if (pr.othersUnresolved > 0) {
    reasons.push(M.text("ready.threads", { count: pr.othersUnresolved }))
  }
  if (pr.approvalsLeft > 0) reasons.push(M.text("ready.approvals", { count: pr.approvalsLeft }))
  const awaited = awaitedOf(pr)
  if (awaited.length > 0) reasons.push(M.text("ready.awaited", some(awaited)))
  if (MERGEABLE.includes(pr.mergeState)) return reasons
  if (pr.awaitedChecks.length > 0) reasons.push(M.text("ready.checks", some(pr.awaitedChecks)))
  if (pr.mergeState === "BEHIND") {
    reasons.push(M.text("ready.behind", { branch: pr.targetBranch }))
  }
  if (reasons.length > 0) return reasons
  // GitHub holds it back and says no more, or has not said yet.
  return [M.text(pr.mergeState === "UNKNOWN" ? "ready.unknown" : "ready.rules")]
}

/** Whether GitHub lets it be merged, and nothing here holds it back. */
export const isReady = (pr: PullRequest): boolean =>
  pr.state === "open" && whyNotReady(pr).length === 0
