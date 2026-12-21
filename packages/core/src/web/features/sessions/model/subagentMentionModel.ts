import type { Session } from "@daive/sdk/contracts"

/** What follows `@` for one of my actions as a subagent of the session: Claude Code's syntax. */
export const SUBAGENT_PREFIX = "agent-"

/** What `@agent-<key>` puts in my message: the mention, and a space to go on writing. */
export const subagentInsertOf = (key: string): string => `@${SUBAGENT_PREFIX}${key} `

/**
 * What the subagents of `session` work on, for the title of the `@agent-` list: the target of its
 * run, as what it works on says it (`worksOn`, the labels of its targets that are not guessed);
 * otherwise, or before they are read, its worktree, or its workspace.
 */
export type SubagentsOn =
  | { readonly _tag: "Target"; readonly label: string }
  | { readonly _tag: "Worktree" }
  | { readonly _tag: "Workspace" }

export const subagentsOnOf = (
  session: Pick<Session, "run" | "worktree">,
  worksOn: ReadonlyArray<string>,
): SubagentsOn => {
  const [label] = worksOn
  if (session.run !== null && label !== undefined) return { _tag: "Target", label }
  return session.worktree === null ? { _tag: "Workspace" } : { _tag: "Worktree" }
}
