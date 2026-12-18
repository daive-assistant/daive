/**
 * What a process of Claude Code tells of its tasks (subagents, commands, monitors, workflows) and
 * of what slows it down, as the port carries it (`ports/ClaudeCode.ts` hands these on). Types and
 * statuses are kept as Claude Code gave them: `taskBook.ts` reads them. `run` is one run of a
 * task: the runs of one task sort, as plain strings, in the order they opened; `null` when Claude
 * Code gave none.
 */

/** What a task counted so far. */
export interface TaskUsage {
  readonly tokens: number
  readonly tools: number
  readonly durationMs: number
}

/** A task started, or a new run of it (`system/task_started`). */
export interface TaskStarted {
  readonly _tag: "TaskStarted"
  readonly task: string
  readonly run: string | null
  /** The call that started it. */
  readonly toolUse: string | null
  /** The subagent's task that started it; one Daive never saw is no parent. */
  readonly parent: string | null
  /** Claude Code's `task_type` (`local_bash`, `local_agent`), as it gave it. */
  readonly type: string | null
  /** A subagent's type (`general-purpose`). */
  readonly agentType: string | null
  readonly label: string
  /** A workflow's name. */
  readonly workflow: string | null
  /** Started in the background; `null` when Claude Code does not say. */
  readonly background: boolean | null
  /** Housekeeping of Claude Code's own: no activity of the session. */
  readonly hidden: boolean
}

/** What a task did so far (`system/task_progress`). */
export interface TaskProgressed {
  readonly _tag: "TaskProgressed"
  readonly task: string
  readonly run: string | null
  readonly label: string | null
  readonly usage: TaskUsage | null
  readonly lastTool: string | null
  readonly summary: string | null
}

/** A change of a task (`system/task_updated`): its status, as Claude Code names it, if it changed. */
export interface TaskChanged {
  readonly _tag: "TaskChanged"
  readonly task: string
  readonly run: string | null
  /** `pending`, `running`, `paused`, `completed`, `failed`, `killed`, or one Daive does not know. */
  readonly status: string | null
  readonly label: string | null
  readonly endedAt: number | null
  readonly error: string | null
  /** Moved to the background (or back); `null` when that did not change. */
  readonly background: boolean | null
}

/** A task reported its end (`system/task_notification`): what wakes Claude. */
export interface TaskReported {
  readonly _tag: "TaskReported"
  readonly task: string
  readonly run: string | null
  readonly toolUse: string | null
  /** `completed`, `failed`, `stopped`, or one Daive does not know. */
  readonly status: string
  /** The process restarted and found the task orphaned. */
  readonly restart: boolean
  readonly summary: string | null
  /** Where Claude Code wrote its output: read by the real adapter alone, never sent on. */
  readonly outputFile: string | null
  readonly usage: TaskUsage | null
  readonly durationMs: number | null
  readonly hidden: boolean
}

/** One task of the list of those that run in the background. */
export interface RunningTask {
  readonly task: string
  readonly run: string | null
  readonly type: string | null
  readonly label: string
  readonly agentType: string | null
  readonly parent: string | null
}

/**
 * Every task that runs in the background now, told on every change, the turn over or not; none
 * when a process opens (`system/background_tasks_changed`, Claude Code's own watchers left out).
 * Once one ends, Claude Code may answer by itself, without a message: a turn of its own.
 */
export interface TasksRunning {
  readonly _tag: "TasksRunning"
  readonly tasks: ReadonlyArray<RunningTask>
}

/**
 * What `tool_use_result` says of a call that answered: its task ended, went to the background,
 * or nothing Daive can tell.
 */
export type Settled = "ended" | "background" | null

/** A subagent called a tool (an `assistant` message with a parent). */
export interface TaskCalled {
  readonly _tag: "TaskCalled"
  /** The subagent's task; `null` when Claude Code does not say. */
  readonly agentId: string | null
  /** The call of the subagent itself. */
  readonly parentToolUse: string
  readonly toolUse: string
  readonly tool: string
  /** What describes the call: a command, an agent's description. */
  readonly command: string | null
}

/** A call of a subagent answered (a `user` message with a parent). */
export interface TaskAnswered {
  readonly _tag: "TaskAnswered"
  readonly agentId: string | null
  readonly parentToolUse: string
  readonly toolUse: string
  readonly isError: boolean
  readonly settled: Settled
  /** A command sent to the background that dies with its subagent's answer. */
  readonly endsWithOwner: boolean
}

/** A call of the conversation itself answered: told right after its `ToolResult`. */
export interface CallAnswered {
  readonly _tag: "CallAnswered"
  readonly toolUse: string
  readonly settled: Settled
}

/** A subagent's call to the API fails and is tried again (`tool_progress.subagent_retry`). */
export interface TaskRetrying {
  readonly _tag: "TaskRetrying"
  readonly agentId: string
  readonly attempt: number
  readonly of: number
  readonly status: number | null
}

/** Claude Code makes room in the conversation (`system/status`), or failed to. */
export interface Compacting {
  readonly _tag: "Compacting"
  readonly on: boolean
  readonly error: string | null
}

/** Claude Code made room in the conversation (`system/compact_boundary`), in tokens. */
export interface Compacted {
  readonly _tag: "Compacted"
  readonly before: number | null
  readonly after: number | null
}

/** A call to the API failed and is tried again in `inMs` (`system/api_retry`). */
export interface Retrying {
  readonly _tag: "Retrying"
  readonly attempt: number
  readonly of: number
  readonly inMs: number
  readonly status: number | null
}

/** What a process tells of its tasks and of what slows it down. */
export type TaskEvent =
  | TaskStarted
  | TaskProgressed
  | TaskChanged
  | TaskReported
  | TasksRunning
  | TaskCalled
  | TaskAnswered
  | CallAnswered
  | TaskRetrying
  | Compacting
  | Compacted
  | Retrying

/** The tools whose call Claude Code may send to the background (`backgroundTasks(toolUse)`). */
export const BACKGROUND_TOOLS: ReadonlySet<string> = new Set(["Bash", "Agent", "Task"])

/**
 * What describes a call of `tool` with `input`, read with care: the command of a `Bash` or a
 * `Monitor`, the description of an agent; `null` when its input says neither.
 */
export const callTextOf = (tool: string, input: unknown): string | null => {
  if (typeof input !== "object" || input === null) return null
  const record = input as Readonly<Record<string, unknown>>
  const pick = (key: string): string | null => {
    const value = record[key]
    return typeof value === "string" && value.trim() !== "" ? value : null
  }
  return tool === "Bash" || tool === "Monitor"
    ? (pick("command") ?? pick("description"))
    : pick("description")
}
