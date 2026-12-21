/**
 * The overview of a session (`OverviewSide`): the files Claude edited, what its
 * answers cost and took and how full its context is, from its conversation and its receipts
 * alone. Pure.
 */
import {
  type ContextUsage,
  contextTokensOf,
  type Receipt,
  SessionsMessages,
  type Text,
  type WorkspaceGit,
} from "@daive/sdk/contracts"
import type { Item } from "./conversationModel.ts"

/** The keys of the notices that Claude Code made room in the conversation (spec 04). */
const COMPACTED: ReadonlySet<string> = new Set(
  [
    SessionsMessages.text("compacted", { before: 0, after: 0 }),
    SessionsMessages.text("compactedPlain"),
  ].flatMap((text) => ("key" in text ? [text.key] : [])),
)

/**
 * The last notice of `items` that Claude Code made room in the conversation, as it was told
 * (`Made room in the conversation: 168k tokens became 41k`); `null` when it never did.
 */
export const compactionOf = (items: ReadonlyArray<Item>): Text | null => {
  for (let at = items.length - 1; at >= 0; at--) {
    const item = items[at]
    if (item?.kind === "notice" && "key" in item.text && COMPACTED.has(item.text.key)) {
      return item.text
    }
  }
  return null
}

/**
 * What the answers of a conversation took: their time (`null` when none told one) and the turns,
 * the one under way included, as the "Turns" menu counts them.
 */
export const usageOf = (
  items: ReadonlyArray<Item>,
): { readonly answerMs: number | null; readonly answers: number } => {
  const ends = items.flatMap((item) => (item.kind === "end" ? [item] : []))
  const times = ends.flatMap((end) => (end.durationMs === null ? [] : [end.durationMs]))
  const messages = items.filter((item) => item.kind === "user" || item.kind === "prompt").length
  return {
    answerMs: times.length === 0 ? null : times.reduce((total, ms) => total + ms, 0),
    answers: Math.max(ends.length, messages),
  }
}

/**
 * How many files changed where a session works, as git said it last: its worktree's, or the main
 * checkout's when it works in the workspace's own folder; `null` when git did not tell.
 */
export const changesCountOf = (
  session: { readonly cwd: string; readonly worktree: { readonly path: string } | null },
  git: WorkspaceGit | null,
): number | null => {
  if (git === null) return null
  if (session.worktree !== null) {
    const path = session.worktree.path
    return git.worktrees.find((worktree) => worktree.path === path)?.dirty ?? null
  }
  return git.status === null ? null : git.status.files.length
}

/**
 * How full a session's context window is: the tokens it holds, the window's size and the share
 * (0 to 1, beyond when over), as the panel shows them; the window and the share `null` while
 * Claude Code has not told the window yet.
 */
export const contextFillOf = (
  context: ContextUsage,
): { readonly used: number; readonly window: number | null; readonly share: number | null } => {
  const used = contextTokensOf(context)
  const window =
    context.windowTokens !== null && context.windowTokens > 0 ? context.windowTokens : null
  return { used, window, share: window === null ? null : used / window }
}

/** A file Claude edited in the session, over all its turns. */
export interface EditedFile {
  /** Relative to the folder; absolute outside it. */
  readonly path: string
  /** The calls that edited it and went well. */
  readonly edits: number
  /** Of its last edit's call: where the conversation shows it. */
  readonly seq: number
  readonly outside: boolean
}

/**
 * The files Claude edited over the turns of `receipts` (18: edits, not lines), the most recently
 * edited first; `more` counts those the receipts did not name (beyond their limit).
 */
export const editedFilesOf = (
  receipts: ReadonlyArray<Receipt>,
): { readonly files: ReadonlyArray<EditedFile>; readonly more: number } => {
  const byPath = new Map<string, EditedFile>()
  let more = 0
  for (const receipt of receipts) {
    more += receipt.filesMore
    for (const file of receipt.files) {
      const known = byPath.get(file.path)
      byPath.set(file.path, {
        path: file.path,
        edits: (known?.edits ?? 0) + file.edits,
        seq: Math.max(known?.seq ?? file.seq, file.seq),
        outside: file.outside,
      })
    }
  }
  return { files: [...byPath.values()].toSorted((a, b) => b.seq - a.seq), more }
}
