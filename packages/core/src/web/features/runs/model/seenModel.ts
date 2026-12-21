/**
 * What the card "Seen by Daive" of a run says (`Run.receipt`, `Run.changed`): its flag, why, how
 * many commands, how many files. Pure: `SeenCard` draws it.
 */
import {
  type CheckKind,
  type Outcome,
  type ReceiptSignal,
  ReceiptsMessages,
  type Run,
  type Text,
} from "@daive/sdk/contracts"

const t = ReceiptsMessages.text

/** A flag as it is shown: an icon, a word, a tone (as the sessions' `SignalLook`). */
export interface SeenFlag {
  readonly signal: Exclude<ReceiptSignal, "quiet">
  readonly tone: "warning" | "danger" | "success" | "neutral"
  readonly label: Text
}

const STRONGEST: ReadonlyArray<CheckKind> = ["test", "build", "typecheck", "lint"]

/** The word of the strongest kind among `checks`. */
const kindWordOf = (checks: ReadonlyArray<CheckKind>): Text | null => {
  switch (STRONGEST.find((kind) => checks.includes(kind))) {
    case "test":
      return t("kindTest")
    case "build":
      return t("kindBuild")
    case "typecheck":
      return t("kindTypecheck")
    case "lint":
      return t("kindLint")
    case undefined:
      return null
  }
}

/** The word of an outcome. */
const outcomeWord = (outcome: Outcome): Text => {
  switch (outcome) {
    case "passed":
      return t("passedWord")
    case "failed":
      return t("failedWord")
    case "unclear":
      return t("unclearWord")
    case "notRun":
      return t("notRun")
    case "cut":
      return t("stopped")
  }
}

/** The card, line by line; `null`: no card. */
export interface SeenLook {
  /** The flag of its sessions as one; `null` when they neither edited nor checked. */
  readonly flag: SeenFlag | null
  /** Why the flag stands: what changed after which check. */
  readonly detail: Text | null
  /** `6 commands, 1 failed`; `null` when none ran. */
  readonly ran: Text | null
  /** What changed in the folder; `null` when nothing is known to have. */
  readonly files: {
    readonly text: Text
    /** `+120 −30`, when git counted them. */
    readonly lines: Text | null
    /** What the count covers, when git counted it. */
    readonly hints: ReadonlyArray<Text>
  } | null
}

/** What its sessions' summary flags, as the line under an answer would. */
const flagOf = (receipt: NonNullable<Run["receipt"]>): SeenFlag | null => {
  switch (receipt.signal) {
    case "quiet":
      return null
    case "stale":
      return { signal: "stale", tone: "warning", label: t("stale") }
    case "failed":
      return { signal: "failed", tone: "danger", label: t("failed") }
    case "fresh":
      return {
        signal: "fresh",
        tone: "success",
        label: receipt.files > 0 ? t("fresh") : t("passed"),
      }
    case "unchecked":
      return { signal: "unchecked", tone: "neutral", label: t("unchecked") }
    case "unclear":
      return { signal: "unclear", tone: "neutral", label: t("unclear") }
  }
}

/** `invoice.ts changed after a test passed at 10:41`, for a flag that is stale. */
const detailOf = (receipt: NonNullable<Run["receipt"]>): Text | null => {
  const [file] = receipt.editedAfter
  const kind = kindWordOf(receipt.check?.checks ?? [])
  if (receipt.signal !== "stale" || file === undefined || receipt.check === null || kind === null) {
    return null
  }
  const words = {
    file,
    others: Math.max(0, receipt.editedAfterCount - 1),
    kind,
    outcome: outcomeWord(receipt.check.outcome),
  }
  return receipt.check.at === null
    ? t("seenStaleDetail", words)
    : t("seenStaleDetailAt", { ...words, at: receipt.check.at })
}

/**
 * The card of `run`: none before it ends with a receipt (a run without a session has none, its
 * steps have theirs), nor when its sessions did nothing Daive could see.
 */
export const seenOf = (run: Pick<Run, "receipt" | "changed">): SeenLook | null => {
  const receipt = run.receipt
  if (receipt === null) return null
  const flag = flagOf(receipt)
  const ran =
    receipt.ran === 0
      ? null
      : receipt.failed === 0
        ? t("commands", { count: receipt.ran })
        : t("commandsFailed", { count: receipt.ran, failed: receipt.failed })
  const changed = run.changed
  const files =
    changed !== null && changed.files > 0
      ? {
          text: t("sinceRunBegan", { count: changed.files }),
          lines:
            changed.additions + changed.deletions === 0
              ? null
              : t("lineCounts", { additions: changed.additions, deletions: changed.deletions }),
          hints: [
            t("sinceRunBeganHint"),
            ...(changed.untracked === 0 ? [] : [t("newFilesHint", { count: changed.untracked })]),
          ],
        }
      : changed === null && receipt.files > 0
        ? { text: t("editedBySessions", { count: receipt.files }), lines: null, hints: [] }
        : null
  if (flag === null && ran === null && files === null) return null
  return { flag, detail: detailOf(receipt), ran, files }
}
