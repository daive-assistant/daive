import type { HoldReason } from "@daive/sdk/contracts"
import type { Text } from "@daive/sdk/i18n"
import { LinearMessages as M } from "../messages.ts"
import { type Drift, type Issue, isOpen, openBlockersOf, type StepId, type Work } from "./model.ts"
import { stageOf } from "./stages.ts"

/**
 * Where an issue stands here: what Daive sees first (a session that asks, a change in Linear under
 * an agent, a merge request ready, an agent at work), then what Linear says (its stage). A step is
 * never a field of a filter: a view shared in git says the same thing to everyone.
 */

/** Why a run waits in the queue, in the words of the list. */
export const heldTextOf = (reason: HoldReason | null): Text => {
  if (reason === null) return M.text("step.why.queued")
  switch (reason._tag) {
    case "Slot":
      return M.text("step.why.held.slot", { working: reason.working })
    case "Paused":
      return M.text("step.why.held.paused")
    case "Quota":
      return M.text("step.why.held.quota", { at: reason.resetsAt })
    case "Later":
      return M.text("step.why.held.later", { at: reason.at })
    case "Target":
      return M.text("step.why.held.target")
    case "Folder":
      return M.text("step.why.held.folder")
    case "Unreachable":
      return M.text("step.why.held.unreachable")
    case "KindMissing":
    case "Reloading":
      return M.text("step.why.held.plugin")
    case "Approval":
      return M.text("step.why.approval")
  }
}

/** What a waiting activity asks of me, in the words of the list. */
const waitingTextOf = (activity: NonNullable<Work["activity"]>): Text => {
  switch (activity.waitingFor) {
    case "question":
      return M.text("step.why.question")
    case "permission":
      return M.text("step.why.permission")
    case "plan":
      return M.text("step.why.plan")
    case "confirm":
      return M.text("step.why.confirm")
    case null:
      return activity.reason?._tag === "Approval"
        ? M.text("step.why.approval")
        : M.text("step.why.waiting")
  }
}

/** The step of an issue's stage, once nothing of Daive says more. */
const stageStepOf = (issue: Issue): { readonly step: StepId; readonly why: Text } => {
  switch (stageOf(issue)) {
    case "triage":
      return { step: "triage", why: M.text("step.why.triage") }
    case "backlog":
      return { step: "backlog", why: M.text("step.why.backlog") }
    case "refine":
      return { step: "refine", why: M.text("row.noDescription") }
    case "blocked":
      return {
        step: "blocked",
        why: M.text("row.blockedBy", { keys: openBlockersOf(issue).join(", ") }),
      }
    case "started":
      return { step: "started", why: M.text("step.why.startedInLinear") }
    case "ready":
      return { step: "ready", why: M.text("step.why.ready") }
    case null:
      return { step: "done", why: M.text("step.why.closed", { state: issue.state.name }) }
  }
}

/**
 * The step of an issue, the first rule that holds: a change in Linear under an agent → `needsMe`,
 * even once closed (an issue canceled under Claude is what I must see, never folded in `Done`);
 * closed → `done`; its activity waits for me (a session asks a question or a permission, a run
 * waits for me, a run held for my go-ahead) → `needsMe`; mine, and a linked target is ready to
 * merge → `needsMe`; its activity works → `working`; a run held for another reason → `upNext`; a
 * linked target is open → `review`; started in Linear, or a branch here → `started`; else its stage.
 */
export const stepOf = (
  issue: Issue,
  work: Work,
  drift: Drift | null,
): { readonly step: StepId; readonly why: Text } => {
  if (drift !== null) return { step: "needsMe", why: M.text("step.why.drift") }
  if (!isOpen(issue)) {
    return { step: "done", why: M.text("step.why.closed", { state: issue.state.name }) }
  }
  const { activity } = work
  if (activity?.activity === "waiting") return { step: "needsMe", why: waitingTextOf(activity) }
  const ready = work.ends.find((end) => end.traits.includes("readyToMerge"))
  if (issue.mine && ready !== undefined) {
    return { step: "needsMe", why: M.text("step.why.readyToMerge", { target: ready.target.label }) }
  }
  if (activity?.activity === "running") return { step: "working", why: M.text("step.why.working") }
  if (activity?.activity === "held") return { step: "upNext", why: heldTextOf(activity.reason) }
  const open = work.ends.find((end) => end.traits.includes("open"))
  if (open !== undefined) {
    return { step: "review", why: M.text("step.why.open", { target: open.target.label }) }
  }
  if (work.branch !== null) {
    return { step: "started", why: M.text("step.why.branch", { branch: work.branch }) }
  }
  return stageStepOf(issue)
}
