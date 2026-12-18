import {
  SESSION_TASK_LIMITS,
  SessionHoldup,
  SessionTask,
  type SessionTaskCause,
  type SessionTaskKind,
  type SessionTaskRetry,
  type SessionTaskState,
  type SessionTaskUsage,
  type ToolResult,
  type ToolUse,
} from "@daive/sdk/contracts"
import {
  BACKGROUND_TOOLS,
  type CallAnswered,
  callTextOf,
  type RunningTask,
  type Settled,
  type TaskAnswered,
  type TaskCalled,
  type TaskChanged,
  type TaskProgressed,
  type TaskReported,
  type TaskRetrying,
  type TaskStarted,
  type TasksRunning,
} from "./taskEvents.ts"

/**
 * The book of a session's tasks: what Claude Code told of them, folded into what they are now.
 * Pure: `TaskBooks` keeps one per session, in memory only.
 *
 * - No order is assumed. A firm end (a report, a terminal `task_updated`, a call that says its
 *   task ended) is final for its run; only a run strictly greater opens the task again, from
 *   `task_started`, `task_updated running` or the list; without a run, only `task_started` does.
 *   What a smaller run says is late, and dropped.
 * - The ends have a strength: report, then terminal `task_updated`, then the call's answer, then a
 *   soft end. A stronger end of the same run replaces a weaker one, never the other way.
 * - A soft end (`lost`) is undone by the first sign of life of the same run: a background task out
 *   of the list for `LOST_AFTER_MS`, a foreground one still alive when the turn ends.
 * - A parent is resolved when shown, never when told.
 * - One line per report, for a background task with no parent, once per run: what wakes Claude.
 */

/** How long a background task may be out of the list before it is held for ended. */
export const LOST_AFTER_MS = 2_000

/** I asked to stop a task: noted before it is asked, so that the end that follows is mine. */
export interface StopAsked {
  readonly _tag: "StopAsked"
  readonly task: string
}

/** What the book folds: the tasks' events, the calls of the conversation, and my stops. */
export type TaskSignal =
  | TaskStarted
  | TaskProgressed
  | TaskChanged
  | TaskReported
  | TasksRunning
  | TaskCalled
  | TaskAnswered
  | CallAnswered
  | TaskRetrying
  | ToolUse
  | ToolResult
  | StopAsked

/** The line a report writes in the conversation: why Claude goes on by itself. */
export interface TaskReport {
  readonly task: string
  readonly run: string | null
  readonly toolUse: string | null
  readonly kind: SessionTaskKind
  readonly label: string
  readonly state: "done" | "failed" | "stopped"
  readonly cause: SessionTaskCause | null
  readonly summary: string | null
  readonly durationMs: number | null
}

/** How strong an end is: a stronger one replaces a weaker one of the same run. */
const ALIVE = 0
const SOFT = 1
const SETTLED = 2
const UPDATED = 3
const REPORTED = 4

interface Task {
  readonly id: string
  readonly run: string | null
  readonly parent: string | null
  readonly toolUse: string | null
  /** Claude Code's `task_type`. */
  readonly type: string | null
  readonly kind: SessionTaskKind
  readonly label: string
  readonly detail: string | null
  /** Its track when it started (`is_backgrounded` of `task_started`). */
  readonly flag: boolean | null
  /** Its track since it moved (`is_backgrounded` of `task_updated`, its call sent to the background). */
  readonly moved: boolean | null
  /** It was in a list once: a background task. */
  readonly listed: boolean
  readonly hidden: boolean
  readonly state: SessionTaskState
  readonly cause: SessionTaskCause | null
  /** The strength of its end; `ALIVE` while it lives. */
  readonly force: number
  readonly startedAt: number
  readonly endedAt: number | null
  readonly usage: SessionTaskUsage | null
  readonly lastTool: string | null
  readonly summary: string | null
  readonly retry: SessionTaskRetry | null
  readonly durationMs: number | null
  readonly stopAsked: boolean
  readonly endsWithOwner: boolean
  /** The runs whose report wrote its line. */
  readonly reported: ReadonlyArray<string>
  /** Since when a background task is out of the list. */
  readonly outSince: number | null
  /** The file its report of this run says holds what it printed; never sent to the web. */
  readonly outputFile: string | null
}

/** A call of a tool, by the conversation (`owner: null`) or by a subagent. */
interface Call {
  readonly toolUse: string
  readonly tool: string
  readonly label: string
  /** The subagent's task that called it; `null`: the conversation's, or one Claude Code did not name. */
  readonly owner: string | null
  /** The call of the subagent that called it; `null` for the conversation's own. */
  readonly ownerCall: string | null
  readonly since: number
  readonly open: boolean
  readonly closedAt: number | null
  readonly settled: Settled
  readonly isError: boolean
  readonly endsWithOwner: boolean
}

export interface TaskBook {
  readonly tasks: ReadonlyMap<string, Task>
  readonly calls: ReadonlyMap<string, Call>
  /** The last list of what runs in the background; `null` until the process told one. */
  readonly list: ReadonlyArray<RunningTask> | null
  /** What a task did before Daive saw it start: kept without making a task of it. */
  readonly early: ReadonlyMap<string, TaskProgressed>
}

export const emptyBook: TaskBook = {
  tasks: new Map(),
  calls: new Map(),
  list: null,
  early: new Map(),
}

export interface Folded {
  readonly book: TaskBook
  /** What changed: nothing, counters only, or a state (a task, a track, a call that ended). */
  readonly change: "none" | "progress" | "state"
  /** The lines to write in the conversation. */
  readonly reports: ReadonlyArray<TaskReport>
  /** When a soft end may next be due; `null`: none waits. */
  readonly settleAt: number | null
}

const cut = (text: string | null, limit: number): string | null =>
  text === null ? null : text.length > limit ? text.slice(0, limit) : text

const runKey = (run: string | null) => run ?? ""

/** How the run `given` stands to the one `held`. */
const relation = (
  given: string | null,
  held: string | null,
): "newer" | "older" | "same" | "unknown" =>
  given === null || held === null
    ? "unknown"
    : given > held
      ? "newer"
      : given < held
        ? "older"
        : "same"

/** The kind of a task, from Claude Code's type and the call that started it. */
export const kindOf = (type: string | null, tool: string | null): SessionTaskKind => {
  switch (type) {
    case "local_bash":
      return tool === "Monitor" ? "monitor" : "shell"
    case "local_agent":
      return "agent"
    case "local_workflow":
      return "workflow"
    default:
      return "other"
  }
}

/** Its track: as Claude Code told it, a move first, else the list, else its kind. */
const backgroundOf = (task: Task): boolean =>
  task.moved ?? task.flag ?? (task.listed ? true : task.kind !== "shell" && task.kind !== "agent")

/** What Claude Code's status of an end means. */
const endStateOf = (status: string): "done" | "failed" | "stopped" =>
  status === "failed" ? "failed" : status === "stopped" || status === "killed" ? "stopped" : "done"

const isListed = (list: ReadonlyArray<RunningTask> | null, task: Task) =>
  list !== null &&
  list.some((entry) => entry.task === task.id && relation(entry.run, task.run) !== "older")

/** A fold under way: the maps are copied once, on their first change. */
class Draft {
  tasks: Map<string, Task>
  calls: Map<string, Call>
  list: ReadonlyArray<RunningTask> | null
  early: Map<string, TaskProgressed>
  change: Folded["change"] = "none"
  readonly reports: Array<TaskReport> = []
  #copied = { tasks: false, calls: false, early: false }

  readonly now: number

  constructor(book: TaskBook, now: number) {
    this.now = now
    this.tasks = book.tasks as Map<string, Task>
    this.calls = book.calls as Map<string, Call>
    this.list = book.list
    this.early = book.early as Map<string, TaskProgressed>
  }

  bump(change: "progress" | "state") {
    if (change === "state" || this.change === "none") this.change = change
  }

  setTask(task: Task) {
    if (!this.#copied.tasks) {
      this.tasks = new Map(this.tasks)
      this.#copied.tasks = true
    }
    this.tasks.set(task.id, task)
  }

  deleteTask(id: string) {
    if (!this.#copied.tasks) {
      this.tasks = new Map(this.tasks)
      this.#copied.tasks = true
    }
    this.tasks.delete(id)
  }

  setCall(call: Call) {
    if (!this.#copied.calls) {
      this.calls = new Map(this.calls)
      this.#copied.calls = true
    }
    this.calls.set(call.toolUse, call)
  }

  deleteCall(id: string) {
    if (!this.#copied.calls) {
      this.calls = new Map(this.calls)
      this.#copied.calls = true
    }
    this.calls.delete(id)
  }

  setEarly(id: string, progress: TaskProgressed | null) {
    if (!this.#copied.early) {
      this.early = new Map(this.early)
      this.#copied.early = true
    }
    if (progress === null) this.early.delete(id)
    else this.early.set(id, progress)
  }

  /** The task started by the call `toolUse`, if the book knows it. */
  taskOfCall(toolUse: string): Task | undefined {
    for (const task of this.tasks.values()) if (task.toolUse === toolUse) return task
    return undefined
  }

  /** Whether a background task out of the list starts to count its time out. */
  outSinceOf(task: Task): number | null {
    if (task.force !== ALIVE || !backgroundOf(task) || this.list === null) return null
    return isListed(this.list, task) ? null : (task.outSince ?? this.now)
  }

  /** `task`, kept, its time out of the list counted again. */
  keep(task: Task, change: "progress" | "state") {
    this.setTask({ ...task, outSince: this.outSinceOf(task) })
    this.bump(change)
  }

  /** A new run of `task`, or the same one again: alive, with nothing of how it ended. */
  reopen(task: Task, run: string | null): Task {
    return {
      ...task,
      run,
      state: "working",
      cause: null,
      force: ALIVE,
      startedAt: this.now,
      endedAt: null,
      usage: null,
      summary: null,
      retry: null,
      durationMs: null,
      stopAsked: false,
      // Without runs, a new life cannot be told from the last: its line may be written again.
      reported: run === null ? [] : task.reported,
      outputFile: null,
    }
  }

  /** `task` alive again: a sign of life undoes a soft end. */
  revive(task: Task): Task {
    return task.force === SOFT
      ? { ...task, state: "working", cause: null, force: ALIVE, endedAt: null }
      : task
  }

  /**
   * Ends `task` with `end`, unless it already ended as strongly: a stop I asked makes it mine. What
   * it started and that dies with it ends too, and its calls close.
   */
  end(
    task: Task,
    end: {
      readonly state: "done" | "failed" | "stopped"
      readonly cause: SessionTaskCause | null
      readonly force: number
      readonly endedAt?: number | null
      readonly summary?: string | null
      readonly usage?: SessionTaskUsage | null
      readonly durationMs?: number | null
    },
  ): Task {
    if (task.force >= end.force) return task
    const mine = task.stopAsked
    const ended: Task = {
      ...task,
      state: mine ? "stopped" : end.state,
      cause: mine ? "me" : end.cause,
      force: end.force,
      endedAt: end.endedAt ?? task.endedAt ?? this.now,
      summary: cut(end.summary ?? task.summary, SESSION_TASK_LIMITS.summary),
      usage: end.usage ?? task.usage,
      durationMs: end.durationMs ?? task.durationMs,
      retry: null,
      outSince: null,
    }
    this.setTask(ended)
    this.bump("state")
    for (const call of this.calls.values()) {
      if (call.open && call.owner === task.id) {
        this.setCall({ ...call, open: false, closedAt: this.now })
      }
    }
    for (const child of this.tasks.values()) {
      if (child.id === task.id || child.parent !== task.id) continue
      if (!child.endsWithOwner || child.force >= SETTLED) continue
      this.end(child, { state: "stopped", cause: "parent", force: SETTLED })
    }
    return ended
  }

  /** The line of a report that just ended `task`, if it writes one. */
  report(task: Task) {
    const key = runKey(task.run)
    if (task.reported.includes(key)) return
    this.setTask({ ...task, reported: [...task.reported, key] })
    const parent = task.parent === null ? undefined : this.tasks.get(task.parent)
    if (!backgroundOf(task) || task.hidden || parent !== undefined) return
    this.reports.push({
      task: task.id,
      run: task.run,
      toolUse: task.toolUse,
      kind: task.kind,
      label: task.label,
      state: task.state === "working" || task.state === "paused" ? "done" : task.state,
      cause: task.cause,
      summary: task.summary,
      durationMs: task.durationMs ?? task.usage?.durationMs ?? null,
    })
  }

  /** What a call that answered says of the task it started. */
  settle(task: Task, call: Call) {
    let next = call.endsWithOwner && !task.endsWithOwner ? { ...task, endsWithOwner: true } : task
    if (call.settled === "background" && next.moved !== true) next = { ...next, moved: true }
    // A subagent's call that started it: that subagent is its parent, if Claude Code named none.
    if (next.parent === null && call.owner !== null && call.owner !== next.id) {
      next = { ...next, parent: call.owner }
    }
    if (next !== task) this.keep(next, "state")
    if (call.settled === "ended") {
      this.end(next, {
        state: call.isError ? "failed" : "done",
        cause: null,
        force: SETTLED,
      })
    }
  }

  /** Closes the call `toolUse`; what it says of its task follows. */
  answer(toolUse: string, settled: Settled, isError: boolean, endsWithOwner: boolean) {
    const held = this.calls.get(toolUse)
    const call: Call = {
      toolUse,
      tool: held?.tool ?? "",
      label: held?.label ?? "",
      owner: held?.owner ?? null,
      ownerCall: held?.ownerCall ?? null,
      since: held?.since ?? this.now,
      open: false,
      closedAt: held?.closedAt ?? this.now,
      settled: settled ?? held?.settled ?? null,
      isError: isError || (held?.isError ?? false),
      endsWithOwner: endsWithOwner || (held?.endsWithOwner ?? false),
    }
    this.setCall(call)
    if (held?.open === true) this.bump("state")
    const task = this.taskOfCall(toolUse)
    if (task !== undefined) this.settle(task, call)
  }

  /** Opens a call; the task it started, if known first, learns its kind and command. */
  call(call: Omit<Call, "open" | "closedAt" | "settled" | "isError" | "endsWithOwner">) {
    const label = cut(call.label, SESSION_TASK_LIMITS.label) ?? ""
    const held = this.calls.get(call.toolUse)
    if (held !== undefined && held.tool !== "") return
    // Known by its answer alone: it learns what it was, and stays closed.
    this.setCall(
      held === undefined
        ? {
            ...call,
            label,
            open: true,
            closedAt: null,
            settled: null,
            isError: false,
            endsWithOwner: false,
          }
        : { ...held, tool: call.tool, label, owner: call.owner, ownerCall: call.ownerCall },
    )
    this.bump("progress")
    const task = this.taskOfCall(call.toolUse)
    if (task !== undefined && task.kind === "shell") {
      this.keep(
        {
          ...task,
          kind: kindOf(task.type, call.tool),
          detail: task.detail || cut(call.label, SESSION_TASK_LIMITS.detail),
        },
        "state",
      )
    }
    if (held !== undefined && task !== undefined) this.link(task.id)
  }

  /** The task that runs the subagent of the call `ownerCall`, or the subagent `agentId`. */
  ownerOf(agentId: string | null, ownerCall: string): Task | undefined {
    return (agentId === null ? undefined : this.tasks.get(agentId)) ?? this.taskOfCall(ownerCall)
  }

  /** What `progress` tells of `task`. */
  progressed(task: Task, progress: TaskProgressed): Task {
    return {
      ...task,
      usage: progress.usage ?? task.usage,
      lastTool: progress.lastTool ?? task.lastTool,
      summary: cut(progress.summary ?? task.summary, SESSION_TASK_LIMITS.summary),
      retry: null,
    }
  }

  /** What Claude Code tells of `started`, on the task it was or a new one. */
  startedTask(started: TaskStarted, held: Task | undefined): Task {
    const call = started.toolUse === null ? undefined : this.calls.get(started.toolUse)
    const type = started.type ?? held?.type ?? null
    const kind = kindOf(type, call?.tool ?? null)
    const detail =
      kind === "shell" || kind === "monitor"
        ? call?.label || null
        : kind === "workflow"
          ? started.workflow
          : started.agentType
    return {
      id: started.task,
      run: started.run ?? held?.run ?? null,
      parent: started.parent ?? held?.parent ?? null,
      toolUse: started.toolUse ?? held?.toolUse ?? null,
      type,
      kind,
      label: cut(started.label, SESSION_TASK_LIMITS.label) || held?.label || started.task,
      detail: cut(detail ?? held?.detail ?? null, SESSION_TASK_LIMITS.detail),
      flag: started.background ?? held?.flag ?? null,
      moved: held?.moved ?? null,
      listed: held?.listed ?? false,
      hidden: started.hidden,
      state: held?.state ?? "working",
      cause: held?.cause ?? null,
      force: held?.force ?? ALIVE,
      startedAt: held?.startedAt ?? this.now,
      endedAt: held?.endedAt ?? null,
      usage: held?.usage ?? null,
      lastTool: held?.lastTool ?? null,
      summary: held?.summary ?? null,
      retry: held?.retry ?? null,
      durationMs: held?.durationMs ?? null,
      stopAsked: held?.stopAsked ?? false,
      endsWithOwner: held?.endsWithOwner ?? false,
      reported: held?.reported ?? [],
      outSince: held?.outSince ?? null,
      outputFile: held?.outputFile ?? null,
    }
  }

  fold(signal: TaskSignal) {
    switch (signal._tag) {
      case "TaskStarted":
        return this.started(signal)
      case "TaskProgressed":
        return this.progress(signal)
      case "TaskChanged":
        return this.changed(signal)
      case "TaskReported":
        return this.reported(signal)
      case "TasksRunning":
        return this.running(signal)
      case "TaskCalled": {
        this.call({
          toolUse: signal.toolUse,
          tool: signal.tool,
          label: signal.command ?? signal.tool,
          owner: signal.agentId,
          ownerCall: signal.parentToolUse,
          since: this.now,
        })
        const owner = this.ownerOf(signal.agentId, signal.parentToolUse)
        if (owner !== undefined && owner.force === ALIVE && owner.lastTool !== signal.tool) {
          this.keep({ ...owner, lastTool: signal.tool }, "progress")
        }
        return
      }
      case "TaskAnswered":
        return this.answer(signal.toolUse, signal.settled, signal.isError, signal.endsWithOwner)
      case "CallAnswered":
        return this.answer(signal.toolUse, signal.settled, false, false)
      case "ToolUse":
        return this.call({
          toolUse: signal.id,
          tool: signal.tool,
          label: callTextOf(signal.tool, signal.input) ?? signal.tool,
          owner: null,
          ownerCall: null,
          since: this.now,
        })
      case "ToolResult":
        return this.answer(signal.id, null, signal.isError, false)
      case "TaskRetrying": {
        const task = this.tasks.get(signal.agentId)
        if (task === undefined || task.force !== ALIVE) return
        const retry = { attempt: signal.attempt, of: signal.of, status: signal.status }
        return this.keep({ ...task, retry }, "progress")
      }
      case "StopAsked": {
        const task = this.tasks.get(signal.task)
        if (task === undefined || task.force >= SETTLED || task.stopAsked) return
        return this.setTask({ ...task, stopAsked: true })
      }
    }
  }

  started(started: TaskStarted) {
    const held = this.tasks.get(started.task)
    if (held !== undefined) {
      const met = relation(started.run, held.run)
      if (met === "older") return
      const reopened =
        met === "newer" || (met === "unknown" && held.force !== ALIVE)
          ? this.reopen(held, started.run ?? held.run)
          : this.revive(held)
      this.keep(this.startedTask(started, reopened), "state")
      return this.link(started.task)
    }
    let task = this.startedTask(started, undefined)
    // What it did before Daive saw it start.
    const early = this.early.get(started.task)
    if (early !== undefined) {
      if (relation(early.run, task.run) !== "older") task = this.progressed(task, early)
      this.setEarly(started.task, null)
    }
    this.keep(task, "state")
    this.link(started.task)
  }

  /** What the call that started the task `id` said of it, if that call already answered. */
  link(id: string) {
    const task = this.tasks.get(id)
    const call = task?.toolUse == null ? undefined : this.calls.get(task.toolUse)
    if (task !== undefined && call !== undefined && !call.open) this.settle(task, call)
  }

  progress(progress: TaskProgressed) {
    const held = this.tasks.get(progress.task)
    if (held === undefined) return this.setEarly(progress.task, progress)
    const met = relation(progress.run, held.run)
    if (met === "older") return
    // A run Daive did not see start yet: kept for when it does.
    if (met === "newer") return this.setEarly(progress.task, progress)
    if (held.force >= SETTLED) return
    const revived = this.revive(held)
    this.keep(this.progressed(revived, progress), revived === held ? "progress" : "state")
  }

  changed(changed: TaskChanged) {
    const held = this.tasks.get(changed.task)
    if (held === undefined) return
    const met = relation(changed.run, held.run)
    if (met === "older") return
    let task: Task = {
      ...held,
      label: cut(changed.label, SESSION_TASK_LIMITS.label) || held.label,
      moved: changed.background ?? held.moved,
    }
    switch (changed.status) {
      case "running":
        task =
          met === "newer"
            ? this.reopen(task, changed.run)
            : task.force === ALIVE && task.state === "paused"
              ? { ...task, state: "working" }
              : this.revive(task)
        return this.keep(task, "state")
      case "paused":
        if (met !== "newer" && task.force === ALIVE) task = { ...task, state: "paused" }
        return this.keep(task, "state")
      case "completed":
      case "failed":
      case "killed": {
        if (met === "newer") task = this.reopen(task, changed.run)
        this.keep(task, "state")
        this.end(this.tasks.get(task.id) ?? task, {
          state: endStateOf(changed.status),
          cause: null,
          force: UPDATED,
          endedAt: changed.endedAt,
          summary: changed.status === "completed" ? null : changed.error,
        })
        return
      }
      default:
        return this.keep(task, "state")
    }
  }

  reported(reported: TaskReported) {
    let held = this.tasks.get(reported.task)
    if (held !== undefined) {
      const met = relation(reported.run, held.run)
      if (met === "older") return
      if (met === "newer") held = this.reopen(held, reported.run)
    }
    // One Daive never saw start (a restart of Daive, a task resumed): it ended in the background.
    const task: Task = held ?? {
      ...this.startedTask(
        {
          _tag: "TaskStarted",
          task: reported.task,
          run: reported.run,
          toolUse: reported.toolUse,
          parent: null,
          type: null,
          agentType: null,
          label: (reported.summary ?? "").split("\n")[0] ?? "",
          workflow: null,
          background: true,
          hidden: reported.hidden,
        },
        undefined,
      ),
    }
    const known: Task = {
      ...task,
      toolUse: task.toolUse ?? reported.toolUse,
      hidden: task.hidden || reported.hidden,
      outputFile: reported.outputFile ?? task.outputFile,
    }
    if (known.force >= REPORTED) return
    this.setTask(known)
    const ended = this.end(known, {
      state: endStateOf(reported.status),
      cause: reported.restart ? "restart" : null,
      force: REPORTED,
      summary: reported.summary,
      usage: reported.usage,
      durationMs: reported.durationMs ?? reported.usage?.durationMs ?? null,
    })
    this.report(ended)
  }

  running(running: TasksRunning) {
    this.list = running.tasks
    this.bump("state")
    for (const entry of running.tasks) {
      const held = this.tasks.get(entry.task)
      if (held === undefined) {
        this.setTask({
          id: entry.task,
          run: entry.run,
          parent: entry.parent,
          toolUse: null,
          type: entry.type,
          kind: kindOf(entry.type, null),
          label: cut(entry.label, SESSION_TASK_LIMITS.label) || entry.task,
          detail: cut(entry.agentType, SESSION_TASK_LIMITS.detail),
          flag: null,
          moved: null,
          listed: true,
          hidden: false,
          state: "working",
          cause: null,
          force: ALIVE,
          startedAt: this.now,
          endedAt: null,
          usage: null,
          lastTool: null,
          summary: null,
          retry: null,
          durationMs: null,
          stopAsked: false,
          endsWithOwner: false,
          reported: [],
          outSince: null,
          outputFile: null,
        })
        continue
      }
      const met = relation(entry.run, held.run)
      // A list that names a run already closed is late: it changes nothing, but tells what a task
      // known by its report alone is.
      if (met === "older" || (met !== "newer" && held.force >= SETTLED)) {
        if (met !== "older" && held.type === null && entry.type !== null) {
          this.setTask({
            ...held,
            type: entry.type,
            kind: kindOf(entry.type, null),
            label: cut(entry.label, SESSION_TASK_LIMITS.label) || held.label,
            detail: held.detail ?? cut(entry.agentType, SESSION_TASK_LIMITS.detail),
          })
        }
        continue
      }
      const task = met === "newer" ? this.reopen(held, entry.run) : this.revive(held)
      this.setTask({
        ...task,
        listed: true,
        parent: entry.parent ?? task.parent,
        outSince: null,
      })
    }
    // What is out of the list counts its time out.
    for (const task of this.tasks.values()) {
      const outSince = this.outSinceOf(task)
      if (outSince !== task.outSince) this.setTask({ ...task, outSince })
    }
  }

  /** The oldest leave first: ended tasks past `ended`, closed calls past `calls`. */
  prune() {
    const ended = [...this.tasks.values()].filter((task) => task.force !== ALIVE)
    if (ended.length > SESSION_TASK_LIMITS.ended) {
      const gone = ended
        .toSorted((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0))
        .slice(0, ended.length - SESSION_TASK_LIMITS.ended)
      for (const task of gone) this.deleteTask(task.id)
    }
    const closed = [...this.calls.values()].filter((call) => !call.open)
    if (closed.length > SESSION_TASK_LIMITS.calls) {
      const gone = closed
        .toSorted((a, b) => (a.closedAt ?? 0) - (b.closedAt ?? 0))
        .slice(0, closed.length - SESSION_TASK_LIMITS.calls)
      for (const call of gone) this.deleteCall(call.toolUse)
    }
    if (this.early.size > SESSION_TASK_LIMITS.ended) {
      const [first] = this.early.keys()
      if (first !== undefined) this.setEarly(first, null)
    }
  }

  /** What dies with its owner ends once that owner ended, whatever came first. */
  orphans() {
    for (const child of [...this.tasks.values()]) {
      if (!child.endsWithOwner || child.force >= SETTLED || child.parent === null) continue
      const owner = this.tasks.get(child.parent)
      if (owner === undefined || owner.force === ALIVE) continue
      this.end(this.tasks.get(child.id) ?? child, {
        state: "stopped",
        cause: "parent",
        force: SETTLED,
      })
    }
  }

  done(): Folded {
    this.orphans()
    this.prune()
    const book: TaskBook = {
      tasks: this.tasks,
      calls: this.calls,
      list: this.list,
      early: this.early,
    }
    return { book, change: this.change, reports: this.reports, settleAt: settleAtOf(book) }
  }
}

/** When the next background task out of the list is held for ended. */
const settleAtOf = (book: TaskBook): number | null => {
  let at: number | null = null
  for (const task of book.tasks.values()) {
    if (task.force !== ALIVE || task.outSince === null) continue
    const due = task.outSince + LOST_AFTER_MS
    if (at === null || due < at) at = due
  }
  return at
}

/** What `signal` changes in `book`, at `now`. */
export const foldTasks = (book: TaskBook, signal: TaskSignal, now: number): Folded => {
  const draft = new Draft(book, now)
  draft.fold(signal)
  return draft.done()
}

/** Soft ends: a background task out of the list for 2 s, a foreground one at the turn's end. */
export const settleTasks = (book: TaskBook, now: number, turnOver: boolean): Folded => {
  const draft = new Draft(book, now)
  for (const task of book.tasks.values()) {
    if (task.force !== ALIVE) continue
    const lost = backgroundOf(task)
      ? task.outSince !== null && now - task.outSince >= LOST_AFTER_MS
      : turnOver
    if (lost) {
      draft.end(draft.tasks.get(task.id) ?? task, { state: "stopped", cause: "lost", force: SOFT })
    }
  }
  if (turnOver) {
    // Claude waits on nothing once its turn ended.
    for (const call of draft.calls.values()) {
      if (call.open && (call.owner === null || draft.tasks.get(call.owner)?.force !== ALIVE)) {
        draft.setCall({ ...call, open: false, closedAt: now })
        draft.bump("state")
      }
    }
  }
  return draft.done()
}

/** The process ended: so did all that lived in it. */
export const closeTasks = (book: TaskBook, cause: "me" | "closed", now: number): Folded => {
  const draft = new Draft(book, now)
  for (const task of book.tasks.values()) {
    if (task.force !== ALIVE) continue
    draft.end(draft.tasks.get(task.id) ?? task, { state: "stopped", cause, force: SETTLED })
  }
  for (const call of draft.calls.values()) {
    if (call.open) draft.setCall({ ...call, open: false, closedAt: now })
  }
  if (draft.list !== null && draft.list.length > 0) draft.bump("state")
  // A process that opens again tells its list again.
  draft.list = []
  for (const id of [...draft.early.keys()]) draft.setEarly(id, null)
  return draft.done()
}

/**
 * The tasks as shown: no hidden one, no foreground shell (it is an open call), each parent
 * resolved to the nearest one shown, a cycle cut at its oldest task; the oldest first.
 */
export const shownTasks = (book: TaskBook): ReadonlyArray<SessionTask> => {
  const shown = [...book.tasks.values()].filter(
    (task) => !task.hidden && !(task.kind === "shell" && !backgroundOf(task)),
  )
  const ids = new Set(shown.map((task) => task.id))
  // The nearest ancestor that is shown, through those that are not.
  const parentOf = new Map<string, string | null>()
  for (const task of shown) {
    let parent = task.parent
    const seen = new Set<string>([task.id])
    while (parent !== null && !ids.has(parent)) {
      if (seen.has(parent)) {
        parent = null
        break
      }
      seen.add(parent)
      parent = book.tasks.get(parent)?.parent ?? null
    }
    parentOf.set(task.id, parent)
  }
  // A cycle is cut at its oldest task.
  for (const task of shown) {
    const path: Array<string> = []
    let at: string | null = task.id
    while (at !== null && !path.includes(at)) {
      path.push(at)
      at = parentOf.get(at) ?? null
    }
    if (at === null) continue
    const cycle = path.slice(path.indexOf(at))
    const oldest = cycle
      .map((id) => book.tasks.get(id))
      .filter((one): one is Task => one !== undefined)
      .toSorted((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id))[0]
    if (oldest !== undefined) parentOf.set(oldest.id, null)
  }
  return shown
    .toSorted((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id))
    .map(
      (task) =>
        new SessionTask({
          id: task.id,
          parent: parentOf.get(task.id) ?? null,
          toolUse: task.toolUse,
          kind: task.kind,
          label: task.label,
          detail: task.detail,
          background: backgroundOf(task),
          state: task.state,
          cause: task.cause,
          startedAt: task.startedAt,
          endedAt: task.endedAt,
          usage: task.usage,
          lastTool: task.lastTool,
          summary: task.summary,
          retry: task.retry,
        }),
    )
}

/**
 * What Claude waits on now: from the oldest open call of the conversation, down through each
 * agent kept in the foreground to its oldest open call. An agent that calls nothing gives its own.
 */
export const holdupOf = (book: TaskBook): SessionHoldup | null => {
  const open = [...book.calls.values()].filter((call) => call.open)
  const oldest = (calls: ReadonlyArray<Call>) =>
    calls.reduce<Call | null>(
      (found, call) => (found === null || call.since < found.since ? call : found),
      null,
    )
  let current = oldest(open.filter((call) => call.owner === null && call.ownerCall === null))
  if (current === null) return null
  let owner: string | null = null
  for (let depth = 0; depth < 32; depth += 1) {
    const at: Call = current
    const agent = [...book.tasks.values()].find(
      (task) =>
        task.toolUse === at.toolUse &&
        task.kind === "agent" &&
        task.force === ALIVE &&
        !backgroundOf(task),
    )
    if (agent === undefined) break
    const inner = oldest(
      open.filter(
        (call) => call.owner === agent.id || (call.owner === null && call.ownerCall === at.toolUse),
      ),
    )
    if (inner === null) break
    current = inner
    owner = agent.id
  }
  return new SessionHoldup({
    toolUse: current.toolUse,
    tool: current.tool,
    label: current.label,
    task: owner,
    since: current.since,
    canBackground: BACKGROUND_TOOLS.has(current.tool),
  })
}

/** How many tasks run in the background: those of the last list that did not end since. */
export const runningInBackground = (book: TaskBook): number =>
  (book.list ?? []).filter((entry) => {
    const task = book.tasks.get(entry.task)
    if (task === undefined || task.force < SETTLED) return true
    return relation(entry.run, task.run) === "newer"
  }).length

/** Where the task `id` stands: unknown to the book, alive, or ended. */
export const taskStanding = (book: TaskBook, id: string): "unknown" | "alive" | "ended" => {
  const task = book.tasks.get(id)
  return task === undefined ? "unknown" : task.force === ALIVE ? "alive" : "ended"
}

/** The live tasks the task `id` started, and theirs, the deepest first: what stops before it. */
export const liveDescendants = (book: TaskBook, id: string): ReadonlyArray<string> => {
  const found: Array<string> = []
  const seen = new Set<string>([id])
  const visit = (parent: string) => {
    for (const task of book.tasks.values()) {
      if (task.parent !== parent || seen.has(task.id)) continue
      seen.add(task.id)
      visit(task.id)
      if (task.force === ALIVE) found.push(task.id)
    }
  }
  visit(id)
  return found
}

/** How many tasks live, whatever their track: what closing the process would end. */
export const liveTasks = (book: TaskBook): number =>
  [...book.tasks.values()].filter((task) => task.force === ALIVE).length

/** Whether what the call `toolUse` ran went to the background: its answer or its task says so. */
export const wentToBackground = (book: TaskBook, toolUse: string): boolean =>
  book.calls.get(toolUse)?.settled === "background" ||
  [...book.tasks.values()].some(
    (task) => task.toolUse === toolUse && task.force === ALIVE && backgroundOf(task),
  )

/**
 * The task whose own work `signal` tells, which its thread may then show: a subagent's call or
 * its answer (by the subagent, else by the task its call started), a progress, a change, a report.
 * `null` for any other signal.
 */
export const movedTaskOf = (book: TaskBook, signal: TaskSignal): string | null => {
  switch (signal._tag) {
    case "TaskCalled":
    case "TaskAnswered": {
      if (signal.agentId !== null && book.tasks.has(signal.agentId)) return signal.agentId
      for (const task of book.tasks.values()) {
        if (task.toolUse === signal.parentToolUse) return task.id
      }
      return signal.agentId
    }
    case "TaskProgressed":
    case "TaskChanged":
    case "TaskReported":
      return signal.task
    default:
      return null
  }
}

/** The kind of the task `id`, as the book knows it; `null` for one it does not know. */
export const kindOfTask = (book: TaskBook, id: string): SessionTaskKind | null =>
  book.tasks.get(id)?.kind ?? null

/**
 * The file that the report of the task `id` named for what it printed; `null` for a task with no
 * report, or one that named none. Read by the adapter alone, which confines it.
 */
export const outputFileOf = (book: TaskBook, id: string): string | null =>
  book.tasks.get(id)?.outputFile ?? null
