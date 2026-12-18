import { Schema } from "effect"
import { KeyedChange } from "../values/KeyedChange.ts"

/**
 * The work a session does besides its conversation, as Claude Code tells it: its tasks (a
 * subagent, a command, a monitor, a workflow) and what Claude waits on now. Kept by the core in
 * memory only, never written: a restart of Daive keeps their number alone (`Session.background`).
 */

/** What a task is; one Claude Code names in a way Daive does not know is `other`. */
export const SessionTaskKind = Schema.Literals(["agent", "shell", "workflow", "monitor", "other"])
export type SessionTaskKind = typeof SessionTaskKind.Type

export const SessionTaskState = Schema.Literals(["working", "paused", "done", "failed", "stopped"])
export type SessionTaskState = typeof SessionTaskState.Type

/** Why a task ended other than by itself; `null` when it did, or while it lives. */
export const SessionTaskCause = Schema.Literals(["me", "closed", "parent", "restart", "lost"])
export type SessionTaskCause = typeof SessionTaskCause.Type

/** What a task counted so far, as Claude Code tells it. */
export const SessionTaskUsage = Schema.Struct({
  tokens: Schema.Number,
  tools: Schema.Number,
  durationMs: Schema.Number,
})
export type SessionTaskUsage = typeof SessionTaskUsage.Type

/** A subagent's call to the API failing again and again (`tool_progress.subagent_retry`). */
export const SessionTaskRetry = Schema.Struct({
  attempt: Schema.Number,
  of: Schema.Number,
  status: Schema.NullOr(Schema.Number),
})
export type SessionTaskRetry = typeof SessionTaskRetry.Type

/**
 * A task of a session. Its texts come from Claude, a command or outside: literal, cut to their
 * limit (`SESSION_TASK_LIMITS`) and scrubbed before they leave the server, never Markdown.
 */
export class SessionTask extends Schema.Class<SessionTask>("SessionTask")({
  id: Schema.String,
  /** The task that started it; `null`: the session itself, or one Daive never saw. */
  parent: Schema.NullOr(Schema.String),
  /** The call of Claude's that started it, when Claude Code tells it. */
  toolUse: Schema.NullOr(Schema.String),
  kind: SessionTaskKind,
  /** What it does, as Claude described it. */
  label: Schema.String,
  /** The command, the agent's type, the workflow's name. */
  detail: Schema.NullOr(Schema.String),
  /** It runs in the background: Claude does not wait for it. */
  background: Schema.Boolean,
  state: SessionTaskState,
  cause: Schema.NullOr(SessionTaskCause),
  startedAt: Schema.Number,
  endedAt: Schema.NullOr(Schema.Number),
  usage: Schema.NullOr(SessionTaskUsage),
  lastTool: Schema.NullOr(Schema.String),
  summary: Schema.NullOr(Schema.String),
  retry: Schema.NullOr(SessionTaskRetry),
}) {}

/** What Claude waits on now: the deepest open call, from the session down. */
export class SessionHoldup extends Schema.Class<SessionHoldup>("SessionHoldup")({
  toolUse: Schema.String,
  /** `Bash`, `Agent`, `mcp__daive__hello_greet`. */
  tool: Schema.String,
  /** The command, the agent's description. */
  label: Schema.String,
  /** The agent whose call it is; `null`: the session's own. */
  task: Schema.NullOr(Schema.String),
  since: Schema.Number,
  /** A `Bash` or `Agent` call: Claude Code may send it to the background. */
  canBackground: Schema.Boolean,
}) {}

/** How much of a task the core keeps and sends: texts in characters, the output in bytes. */
export const SESSION_TASK_LIMITS = {
  label: 200,
  detail: 1_000,
  summary: 600,
  /** Ended tasks kept per session, the oldest leaving first. */
  ended: 200,
  /** Closed calls kept per session, the oldest leaving first. */
  calls: 2_000,
  thread: 2_000,
  outputBytes: 8_192,
} as const

/**
 * What changed in the tasks of a session, and what Claude waits on now (`WatchSessionTasks`): the
 * first of a stream is a reset, then each change by key. `holdup` is always whole.
 */
export const SessionTasksChange = Schema.Struct({
  ...KeyedChange(SessionTask).fields,
  holdup: Schema.NullOr(SessionHoldup),
})
export type SessionTasksChange = typeof SessionTasksChange.Type
