/**
 * What the line under an answer and its panel say of a turn's receipt (`receiptsOf`): which flag,
 * which words, which rows. Pure: `ReceiptLine` and `ReceiptPanel` draw it.
 */
import {
  type CheckKind,
  claimOf,
  literal,
  type Outcome,
  type Receipt,
  type ReceiptCommand,
  type ReceiptFile,
  type ReceiptSignal,
  ReceiptsMessages,
  type Text,
} from "@daive/sdk/contracts"
import type { Turn } from "./turnsModel.ts"

const t = ReceiptsMessages.text

/** How many rows a section shows before `+N more`. */
export const RECEIPT_ROWS = 8

/** A signal as it is shown: an icon, a word, a tone; `null` says nothing. */
export interface SignalLook {
  readonly signal: Exclude<ReceiptSignal, "quiet">
  readonly tone: "warning" | "danger" | "success" | "neutral"
  readonly label: Text
}

/** Whether a receipt has anything to show under its answer: a file, a command, its cost or its duration. */
export const hasReceiptLine = (receipt: Receipt): boolean =>
  receipt.files.length + receipt.filesMore + receipt.commands.length + receipt.commandsMore > 0 ||
  receipt.costUsd !== null ||
  receipt.durationMs !== null

/** Whether a file's edit raises the flag: inside the folder, not a doc. */
const counts = (file: ReceiptFile) => !file.outside && !file.inert

/** For each receipt, whether an edit that counts came in it or before it. */
export const editedSoFar = (receipts: ReadonlyArray<Receipt>): ReadonlyArray<boolean> => {
  let edited = false
  return receipts.map((receipt) => {
    edited = edited || receipt.files.some(counts) || receipt.filesMore > 0
    return edited
  })
}

const STRONGEST: ReadonlyArray<CheckKind> = ["test", "build", "typecheck", "lint"]

/** The strongest kind among `checks`. */
export const strongestKind = (checks: ReadonlyArray<CheckKind>): CheckKind | null =>
  STRONGEST.find((kind) => checks.includes(kind)) ?? null

/** The word of a kind of check. */
export const kindWord = (kind: CheckKind): Text => {
  switch (kind) {
    case "test":
      return t("kindTest")
    case "typecheck":
      return t("kindTypecheck")
    case "lint":
      return t("kindLint")
    case "build":
      return t("kindBuild")
  }
}

/** The word of an outcome. */
export const outcomeWord = (outcome: Outcome): Text => {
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

/** The flag of `receipt`; `editedBefore`: an edit that counts came by its end. */
export const signalLookOf = (receipt: Receipt, editedBefore: boolean): SignalLook | null => {
  switch (receipt.signal) {
    case "quiet":
      return null
    case "stale": {
      const kind = receipt.weakerSince ? strongestKind(receipt.check?.checks ?? []) : null
      const label =
        kind === "test"
          ? t("staleAfterTest")
          : kind === "build"
            ? t("staleAfterBuild")
            : kind === "typecheck"
              ? t("staleAfterTypecheck")
              : t("stale")
      return { signal: "stale", tone: "warning", label }
    }
    case "failed":
      return { signal: "failed", tone: "danger", label: t("failed") }
    case "fresh":
      return { signal: "fresh", tone: "success", label: editedBefore ? t("fresh") : t("passed") }
    case "unchecked":
      return { signal: "unchecked", tone: "neutral", label: t("unchecked") }
    case "unclear":
      return { signal: "unclear", tone: "neutral", label: t("unclear") }
  }
}

/** `test passed 10:41`: a check, its outcome and when it ended, when known. */
export const checkPartOf = (check: ReceiptCommand): Text | null => {
  const kind = strongestKind(check.checks)
  if (kind === null) return null
  const words = { kind: kindWord(kind), outcome: outcomeWord(check.outcome) }
  return check.at === null ? t("checkPart", words) : t("checkPartAt", { ...words, at: check.at })
}

/** What a check of mine says in the folded line: its command when it failed, who, its code, when. */
const myCheckPartsOf = (check: ReceiptCommand, signal: ReceiptSignal): ReadonlyArray<Text> => [
  ...(signal === "failed" ? [literal(check.command)] : []),
  t("byMe"),
  ...(check.exitCode === null ? [] : [t("exit", { code: check.exitCode })]),
  ...(check.at === null ? [] : [t("at", { at: check.at })]),
]

/** The parts of the folded line after its flag: files, commands, the check. */
export const linePartsOf = (receipt: Receipt): ReadonlyArray<Text> => {
  const parts: Array<Text> = []
  const files = receipt.files.length + receipt.filesMore
  if (files > 0) parts.push(t("files", { count: files }))
  const commands = receipt.commands.length + receipt.commandsMore
  if (commands > 0) {
    parts.push(
      receipt.failed === 0
        ? t("commands", { count: commands })
        : t("commandsFailed", { count: commands, failed: receipt.failed }),
    )
  }
  if (receipt.check?.by === "me") {
    parts.push(...myCheckPartsOf(receipt.check, receipt.signal))
  } else {
    const check = receipt.check === null ? null : checkPartOf(receipt.check)
    if (check !== null) parts.push(check)
  }
  return parts
}

/** Claude's last text in `turn`: what it ended its answer on; `null` when it wrote none. */
export const lastTextOf = (turn: Turn): string | null => {
  for (let index = turn.answer.length - 1; index >= 0; index--) {
    const item = turn.answer[index]
    if (item?.kind === "assistant" && item.text.trim() !== "") return item.text
  }
  return null
}

/**
 * What the folded line puts right after its flag when Claude's last text (`lastText`) says tests
 * pass and no passing check came after the last edit: `Says tests pass · no passing check seen
 * after the last edit`. The fact beside the sentence; I conclude.
 */
export const claimPartsOf = (receipt: Receipt, lastText: string | null): ReadonlyArray<Text> =>
  claimOf(lastText, receipt) === "testsPass" ? [t("claimTestsPass"), t("claimUnbacked")] : []

/** Why an outcome is unclear, in a sentence. */
export const unclearReasonOf = (command: ReceiptCommand): Text | null => {
  switch (command.unclear) {
    case "piped":
      return t("reasonPiped")
    case "noCode":
      return t("reasonNoCode")
    case "overlapped":
      return t("reasonOverlapped")
    case "background":
      return t("reasonBackground")
    default:
      return null
  }
}

/** What the panel says under its flag: which files changed after which check, or why it doubts. */
export const signalDetailOf = (receipt: Receipt): Text | null => {
  const check = receipt.check
  if (check === null) return null
  if (receipt.signal === "stale") {
    const [file] = receipt.editedAfter
    if (file === undefined) return null
    const words = {
      file,
      others: Math.max(0, receipt.editedAfterCount - 1),
      command: check.command,
      outcome: outcomeWord(check.outcome),
    }
    return check.at === null
      ? t("staleDetail", words)
      : t("staleDetailAt", { ...words, at: check.at })
  }
  if (receipt.signal === "unclear") {
    return unclearReasonOf(check) ?? (receipt.subagentAfter ? t("reasonSubagent") : null)
  }
  return null
}

/** The short note at the end of a command's row: who ran it, how it ended. */
export const commandNotesOf = (command: ReceiptCommand): ReadonlyArray<Text> => {
  const notes: Array<Text> = []
  if (command.by === "me") notes.push(t("byMe"))
  switch (command.outcome) {
    case "failed":
      if (command.exitCode !== null) notes.push(t("exit", { code: command.exitCode }))
      break
    case "unclear":
      notes.push(t("unclearWord"))
      break
    case "notRun":
      notes.push(t("notRun"))
      break
    case "cut":
      notes.push(t("stopped"))
      break
    default:
      break
  }
  return notes
}

/** The note of a file's row: a doc, or outside the folder. */
export const fileNoteOf = (file: ReceiptFile): Text | null =>
  file.outside ? t("outside") : file.inert ? t("docs") : null

/** The title of the commands' section. */
export const ranTitleOf = (receipt: Receipt): Text => {
  const count = receipt.commands.length + receipt.commandsMore
  return receipt.failed === 0
    ? t("ran", { count })
    : t("ranFailed", { count, failed: receipt.failed })
}

/**
 * What `Shift+R` runs for `receipt`: the check its flag speaks of, alone and whole (never behind
 * the pipe that hid its outcome), when the flag asks for another look; `null` otherwise.
 */
export const rerunOf = (receipt: Receipt): string | null =>
  receipt.signal === "stale" || receipt.signal === "failed" || receipt.signal === "unclear"
    ? (receipt.check?.rerun ?? null)
    : null

/** Why a check cannot be run again now, `null` when it can. */
export const rerunWhyNot = (state: {
  /** Claude works: a turn, or tasks in the background. */
  readonly working: boolean
  /** A command of mine runs in the session already. */
  readonly busy: boolean
}): Text | null => (state.working ? t("rerunWorking") : state.busy ? t("rerunBusy") : null)

/** The `seq` each turn starts at, as the page cuts them. */
export const turnStartsOf = (turns: ReadonlyArray<Turn>): ReadonlyArray<number> =>
  turns.map((turn) => turn.message?.seq ?? turn.answer[0]?.seq ?? 0)

/**
 * Whether the turn at `index` of `count` shows its line: one with a file, a command, a cost or a
 * duration, but the last while the session works (an edit in the middle of a turn is no news).
 */
export const showsReceipt = (
  receipt: Receipt | undefined,
  index: number,
  count: number,
  underWay: boolean,
): receipt is Receipt =>
  receipt !== undefined && hasReceiptLine(receipt) && !(underWay && index === count - 1)

/** The key of the last turn's receipt, the one `r` opens; `null` when it shows none. */
export const lastReceiptKeyOf = (
  turns: ReadonlyArray<Turn>,
  receipts: ReadonlyArray<Receipt>,
  underWay: boolean,
): string | null => {
  const index = turns.length - 1
  const turn = turns[index]
  return turn !== undefined && showsReceipt(receipts[index], index, turns.length, underWay)
    ? receiptFoldKey(turn.key)
    : null
}

/** The fold that keeps a turn's receipt open. */
export const receiptFoldKey = (turnKey: string) => `receipt:${turnKey}`
