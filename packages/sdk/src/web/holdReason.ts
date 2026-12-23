import type { HoldReason, Text } from "../contracts/index.ts"
import { SdkWebMessages } from "./messages.ts"

/** A folder's key as a sentence shows it: `api · fix/login`. Pure. */
export const folderLabelOf = (folder: string): string => folder.replace("#", " · ")

/** What a reason says of the runs it names, as the page knows them. */
export interface ReasonContext {
  /** The label of the run `id` (its action's), `null` when the page does not know it. */
  readonly labelOf: (id: string) => string | null
  /** The label of the first target of the run `id`, `null` for none or unknown. */
  readonly targetOf: (id: string) => string | null
  /** Whether the run `id` was cut (`interrupted`): it holds its folder until I resume or stop it. */
  readonly cut: (id: string) => boolean
}

/** For a place that knows no run by its id: the sentence says it without their names. */
export const NO_NAMES: ReasonContext = {
  labelOf: () => null,
  targetOf: () => null,
  cut: () => false,
}

/**
 * Why the run `id` waits, in a sentence, as the queue says it: the run a reason names by its label,
 * its folder as `api · fix/login`. Pure.
 */
export const reasonText = (reason: HoldReason, id: string, context: ReasonContext): Text => {
  const text = SdkWebMessages.text
  switch (reason._tag) {
    case "Approval":
      return reason.note ?? text("holdReason.approval")
    case "KindMissing":
      return text("holdReason.kindMissing")
    case "Reloading":
      return text("holdReason.reloading", { plugin: reason.plugin })
    case "Paused":
      if (reason.only === "all") return text("holdReason.paused")
      return reason.until === undefined
        ? text("holdReason.alonePaused")
        : text("holdReason.aloneHeld", { at: reason.until })
    case "Unreachable": {
      const target = context.targetOf(id)
      return target === null
        ? text("holdReason.unreachableIts")
        : text("holdReason.unreachable", { target })
    }
    case "Later":
      return reason.note === null
        ? text("holdReason.later", { at: reason.at })
        : text("holdReason.tryAgain", { at: reason.at })
    case "Quota":
      return reason.yielding === null
        ? text("holdReason.quota", { at: reason.resetsAt })
        : text(
            reason.yielding.window === "session"
              ? "holdReason.quotaYieldSession"
              : "holdReason.quotaYieldWeek",
            {
              percent: Math.floor(reason.yielding.utilization),
              at: reason.resetsAt,
            },
          )
    case "Target": {
      const action = context.labelOf(reason.run)
      const target = context.targetOf(reason.run) ?? context.targetOf(id)
      return action === null
        ? text("holdReason.targetAnother")
        : target === null
          ? text("holdReason.targetIts", { action })
          : text("holdReason.target", { action, target })
    }
    case "Folder": {
      const action = context.labelOf(reason.run)
      const folder = folderLabelOf(reason.folder)
      if (action === null) return text("holdReason.folderAnother", { folder })
      return context.cut(reason.run)
        ? text("holdReason.folderCut", { action, folder })
        : text("holdReason.folder", { action, folder })
    }
    case "Slot":
      return reason.alone
        ? text("holdReason.slotAlone", { n: reason.working })
        : text("holdReason.slot", { n: reason.atOnce })
  }
}
