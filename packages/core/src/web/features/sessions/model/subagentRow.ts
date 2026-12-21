import type { SessionTask } from "@daive/sdk/contracts"
import type { Item } from "./conversationModel.ts"

/**
 * Where the call of one of my agents as a subagent stands, as the line under its card says it.
 * `started`: Claude Code has not told its task yet; `cut`: it never will, for Daive restarted (its
 * book of tasks lives in memory), or the answer went on without it.
 */
export type SubagentRow =
  | { readonly _tag: "declined" }
  | { readonly _tag: "started" }
  | { readonly _tag: "working"; readonly paused: boolean }
  | { readonly _tag: "ended"; readonly state: "done" | "failed" | "stopped" }
  | { readonly _tag: "cut" }

/**
 * Where the call `call` stands: by its task when the session still knows it, else by its answer;
 * with neither, it is cut when the process is gone or the conversation went on past it (an answer
 * that ended, a message of mine), and only just started otherwise. Pure.
 */
export const subagentRowOf = (input: {
  readonly allowed: boolean
  readonly task: Pick<SessionTask, "state"> | null
  readonly call: string
  readonly items: ReadonlyArray<Item>
  /** Whether a process of Claude Code is open for the session. */
  readonly live: boolean
}): SubagentRow => {
  if (!input.allowed) return { _tag: "declined" }
  const { task } = input
  if (task !== null) {
    return task.state === "working" || task.state === "paused"
      ? { _tag: "working", paused: task.state === "paused" }
      : { _tag: "ended", state: task.state }
  }
  const at = input.items.findIndex((item) => item.kind === "tool" && item.use.id === input.call)
  const found = at < 0 ? null : input.items[at]
  if (found?.kind === "tool" && found.result !== null) {
    return { _tag: "ended", state: found.result.isError ? "failed" : "done" }
  }
  const wentOn = at >= 0 && input.items.slice(at + 1).some((item) => isPast(item))
  return !input.live || wentOn ? { _tag: "cut" } : { _tag: "started" }
}

/** What only comes after a call whose answer is over: the end of an answer, a message of mine. */
const isPast = (item: Item): boolean => item.kind === "end" || item.kind === "user"
