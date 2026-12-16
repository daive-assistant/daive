/**
 * The Activity panel of a session: the tools it used and what its answers
 * cost and took, from its conversation alone. Pure.
 */
import { type ContextUsage, contextTokensOf, type WorkspaceGit } from "@daive/sdk/contracts"
import { type Item, isRequestTool } from "./conversationModel.ts"
import { isFailedResult } from "./toolLooks.ts"

/** A tool and how many times the conversation called it. */
export interface ToolCount {
  readonly tool: string
  readonly count: number
}

/** The tools that send a subagent: told apart, under "Subagents". */
const SUBAGENT_TOOLS: ReadonlySet<string> = new Set(["Task", "Agent"])

/**
 * The tools `items` called, the most called first, then in the order they first came; a call
 * still waiting for my yes did not run, a question or a plan is mine to answer, and a subagent
 * is not a tool here (`subagentsOf`).
 */
export const toolsUsedOf = (items: ReadonlyArray<Item>): ReadonlyArray<ToolCount> => {
  const counts = new Map<string, number>()
  for (const item of items) {
    // A question or a plan is a card I answered, not a tool Claude ran.
    if (item.kind !== "tool" || SUBAGENT_TOOLS.has(item.use.tool) || isRequestTool(item.use.tool))
      continue
    if (item.request !== null && item.request.answer === null) continue
    counts.set(item.use.tool, (counts.get(item.use.tool) ?? 0) + 1)
  }
  const order = [...counts.keys()]
  return [...counts.entries()]
    .map(([tool, count]) => ({ tool, count }))
    .toSorted((a, b) => b.count - a.count || order.indexOf(a.tool) - order.indexOf(b.tool))
}

/** A subagent Claude sent, for the Activity panel: what it was sent to do, and whether it is back. */
export interface SubagentOf {
  readonly seq: number
  readonly description: string
  readonly state: "running" | "done" | "failed"
}

/** The subagents of `items`, in the order they were sent. */
export const subagentsOf = (items: ReadonlyArray<Item>): ReadonlyArray<SubagentOf> =>
  items.flatMap((item) => {
    if (item.kind !== "tool" || !SUBAGENT_TOOLS.has(item.use.tool)) return []
    const input = item.use.input
    const description =
      typeof input === "object" && input !== null && "description" in input
        ? String((input as { readonly description: unknown }).description)
        : ""
    return [
      {
        seq: item.seq,
        description,
        state: item.result === null ? "running" : isFailedResult(item.result) ? "failed" : "done",
      },
    ]
  })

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
