import type { Text } from "@daive/sdk/i18n"
import { LinearMessages as M } from "../messages.ts"
import { type Issue, isOpen, openBlockersOf, type StageId } from "./model.ts"

/**
 * What Linear says of an issue, for the recommendations (`recommendAt`): its state, its blockers
 * and its description. Never what Daive does: a stage does not say that an agent works.
 */

/** Where an open issue stands in Linear; `null` once it is closed. */
export const stageOf = (issue: Issue): StageId | null => {
  if (!isOpen(issue)) return null
  switch (issue.state.type) {
    case "triage":
      return "triage"
    case "backlog":
      return "backlog"
    case "started":
      return "started"
    default:
      if (openBlockersOf(issue).length > 0) return "blocked"
      return issue.description.trim() === "" ? "refine" : "ready"
  }
}

/** The stages, most urgent first, as the catalog shows them: each with its rule. */
export const STAGES = [
  {
    id: "triage",
    label: M.text("stage.triage"),
    rule: M.text("stage.triage.rule"),
    tone: "warn",
  },
  {
    id: "backlog",
    label: M.text("stage.backlog"),
    rule: M.text("stage.backlog.rule"),
    tone: "neutral",
  },
  {
    id: "refine",
    label: M.text("stage.refine"),
    rule: M.text("stage.refine.rule"),
    tone: "warn",
  },
  {
    id: "ready",
    label: M.text("stage.ready"),
    rule: M.text("stage.ready.rule"),
    tone: "ok",
  },
  {
    id: "started",
    label: M.text("stage.started"),
    rule: M.text("stage.started.rule"),
    tone: "neutral",
  },
  {
    id: "blocked",
    label: M.text("stage.blocked"),
    rule: M.text("stage.blocked.rule"),
    tone: "danger",
    block: true,
  },
] as const satisfies ReadonlyArray<{
  readonly id: StageId
  readonly label: Text
  readonly rule: Text
  readonly tone: "ok" | "warn" | "danger" | "neutral"
  readonly block?: boolean
}>
