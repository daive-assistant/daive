import { Schema } from "effect"

/**
 * What Daive saw done under an answer of Claude: the files it edited, the commands it ran and how
 * they ended, and one flag over the whole conversation ("Edited after the last check"). Computed
 * from the conversation alone (`book.ts`), the same on every side. Nothing here imports the
 * sessions: a session's contract imports this one.
 */

/** What a command checks. `test` covers all, `build` and `typecheck` cover `lint`. */
export const CheckKind = Schema.Literals(["test", "typecheck", "lint", "build"])
export type CheckKind = typeof CheckKind.Type

/**
 * passed, failed: its own exit code says so. unclear: see `unclear`. notRun: denied. cut: its turn
 * ended, or I stopped it, before it did. `notRun` and `cut` are never a check.
 */
export const Outcome = Schema.Literals(["passed", "failed", "unclear", "notRun", "cut"])
export type Outcome = typeof Outcome.Type

/** Why an outcome is unclear. */
export const Unclear = Schema.Literals(["piped", "noCode", "overlapped", "background"])
export type Unclear = typeof Unclear.Type

/** The flag of a conversation: what its checks say of its edits. */
export const ReceiptSignal = Schema.Literals([
  "stale",
  "failed",
  "fresh",
  "unchecked",
  "unclear",
  "quiet",
])
export type ReceiptSignal = typeof ReceiptSignal.Type

/** Who ran a command: Claude, or I (from a request's card, or `!`). */
export const RanBy = Schema.Literals(["claude", "me"])
export type RanBy = typeof RanBy.Type

export const ReceiptCommand = Schema.Struct({
  /** Control and bidi characters removed, on one line, at most 200 characters. */
  command: Schema.String,
  by: RanBy,
  /** Empty: not a check. */
  checks: Schema.Array(CheckKind),
  outcome: Outcome,
  unclear: Schema.NullOr(Unclear),
  exitCode: Schema.NullOr(Schema.Int),
  /** Of its call, or of my message: where it is shown. */
  seq: Schema.Int,
  /** When it ended, epoch milliseconds; `null` when read back. */
  at: Schema.NullOr(Schema.Number),
  /** What `Shift+R` runs: its checks alone, whole; `null` when that cannot be told apart. */
  rerun: Schema.NullOr(Schema.String),
})
export type ReceiptCommand = typeof ReceiptCommand.Type

export const ReceiptFile = Schema.Struct({
  /** Relative to the folder; absolute outside it. */
  path: Schema.String,
  outside: Schema.Boolean,
  /** `.md`, `.mdx`, `.txt`, `.rst`, `.adoc`: listed, never flags. */
  inert: Schema.Boolean,
  /** The calls that went well. */
  edits: Schema.Int,
  /** Of its last edit's call. */
  seq: Schema.Int,
  at: Schema.NullOr(Schema.Number),
})
export type ReceiptFile = typeof ReceiptFile.Type

/** The most files and commands a receipt lists; `filesMore` and `commandsMore` count the rest. */
export const RECEIPT_LIST_LIMIT = 200
/** The most paths a receipt names as edited after its check. */
export const RECEIPT_EDITED_AFTER_LIMIT = 20
/** The most paths a summary names as edited after its check. */
export const SUMMARY_EDITED_AFTER_LIMIT = 5

/** One turn: its own files and commands, and the signal of the conversation as it stood at its end. */
export const Receipt = Schema.Struct({
  /** The latest first. */
  files: Schema.Array(ReceiptFile),
  filesMore: Schema.Int,
  /** In order. */
  commands: Schema.Array(ReceiptCommand),
  commandsMore: Schema.Int,
  ran: Schema.Int,
  failed: Schema.Int,
  signal: ReceiptSignal,
  /** The one the signal speaks of. */
  check: Schema.NullOr(ReceiptCommand),
  /** Stale, though a lesser check ran since. */
  weakerSince: Schema.Boolean,
  editedAfter: Schema.Array(Schema.String),
  editedAfterCount: Schema.Int,
  subagentAfter: Schema.Boolean,
  /**
   * The turn's: its `TurnFinished.costUsd` (the session's total) less the one before, as `itemsOf`
   * counts it; `null` when read back.
   */
  costUsd: Schema.NullOr(Schema.Number),
  durationMs: Schema.NullOr(Schema.Number),
})
export type Receipt = typeof Receipt.Type

/** What a row, a run and a file keep, over the whole conversation: never a command's text. */
export const ReceiptSummary = Schema.Struct({
  signal: ReceiptSignal,
  files: Schema.Int,
  ran: Schema.Int,
  failed: Schema.Int,
  editedAfter: Schema.Array(Schema.String),
  editedAfterCount: Schema.Int,
  check: Schema.NullOr(
    Schema.Struct({
      checks: Schema.Array(CheckKind),
      outcome: Outcome,
      by: RanBy,
      at: Schema.NullOr(Schema.Number),
    }),
  ),
})
export type ReceiptSummary = typeof ReceiptSummary.Type

/** From the worst signal to the mildest. */
const WORST_FIRST: ReadonlyArray<ReceiptSignal> = [
  "stale",
  "failed",
  "unclear",
  "unchecked",
  "fresh",
  "quiet",
]

/** Several sessions as one: the worst signal (stale, failed, unclear, unchecked, fresh, quiet), counts added. */
export const mergeReceipts = (all: ReadonlyArray<ReceiptSummary>): ReceiptSummary | null => {
  if (all.length === 0) return null
  const worst = all.reduce((a, b) =>
    WORST_FIRST.indexOf(b.signal) < WORST_FIRST.indexOf(a.signal) ? b : a,
  )
  const editedAfter = all.flatMap((one) => one.editedAfter).slice(0, SUMMARY_EDITED_AFTER_LIMIT)
  return {
    signal: worst.signal,
    files: all.reduce((sum, one) => sum + one.files, 0),
    ran: all.reduce((sum, one) => sum + one.ran, 0),
    failed: all.reduce((sum, one) => sum + one.failed, 0),
    editedAfter,
    editedAfterCount: all.reduce((sum, one) => sum + one.editedAfterCount, 0),
    check: worst.check,
  }
}
