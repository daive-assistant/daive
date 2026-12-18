/**
 * The tasks a scripted process runs (`step.task`, and the `Subagent` and `Background` steps played
 * by the same code): each plays its steps in a fiber of the process, so that it outlives the turn
 * that started it once it runs in the background, and ends with the process. `LiveTasks` keeps them,
 * tells what Claude Code tells of them (their reports, the list of those in the background) and
 * answers the port's `stopTask` and `background`. No I/O of its own.
 */
import { Cause, Clock, Deferred, Effect, Exit, Fiber, type Scope } from "effect"
import type { RunningTask, TaskEvent, TaskUsage } from "../../domain/taskEvents.ts"

/** How a task ends by itself: `silent`, without a word from Claude Code. */
export type TaskEndState = "done" | "failed" | "stopped" | "silent"

/** What the call that started a task in the foreground gets back, once it no longer waits. */
export type TaskSettled =
  /** It ended by itself, in the foreground. */
  | {
      readonly _tag: "Ended"
      readonly state: TaskEndState
      /** What its call answers. */
      readonly text: string
    }
  /** It went on in the background: the call answers at once. */
  | { readonly _tag: "Background" }
  /** I stopped it (`stopTask`, or the turn it ran in was stopped). */
  | { readonly _tag: "Stopped" }
  /** Its fiber ended otherwise (an ask parked, a bug): the caller ends as it did. */
  | { readonly _tag: "Cut"; readonly cause: Cause.Cause<never> }

/** A task of the process. */
export interface LiveTask {
  readonly id: string
  readonly run: string
  /** The call that started it. */
  readonly toolUse: string
  /** The task of this process that started it: it stops with it, after it. */
  readonly owner: string | null
  /** What the list says of it while it runs in the background. */
  readonly listed: RunningTask
  readonly startedAt: number
  /** It runs in the background (from the start, or since it was sent there). */
  background: boolean
  ended: boolean
  usage: TaskUsage | null
  fiber: Fiber.Fiber<void> | null
  readonly settled: Deferred.Deferred<TaskSettled>
}

/** How a task ended by itself, as its steps say. */
export interface TaskEnd {
  readonly state: TaskEndState
  readonly summary: string | null
  /** What its call answers when it ended in the foreground. */
  readonly text: string
}

/** What Claude Code calls each state of an end in its report. */
const STATUS: Readonly<Record<"done" | "failed" | "stopped", string>> = {
  done: "completed",
  failed: "failed",
  stopped: "stopped",
}

/** Where a scripted Claude Code keeps what the commands of a session printed, as a report names it. */
export const SCRIPTED_OUTPUTS = "/scripted/tasks"

/** The tasks of one scripted process, those that ended included (their ids are never named again). */
export class LiveTasks {
  readonly #all = new Map<string, LiveTask>()
  readonly #scope: Scope.Scope
  readonly #tell: (event: TaskEvent) => Effect.Effect<void>
  readonly #nextId: () => string
  readonly #outputFile: (task: string) => string | null

  /**
   * `scope` is the process's, where the tasks' fibers run; `tell` hands an event of a task to the
   * process's events; `nextId` names a new task (`scripted-task-<n>`).
   */
  constructor(options: {
    readonly scope: Scope.Scope
    readonly tell: (event: TaskEvent) => Effect.Effect<void>
    readonly nextId: () => string
    /** The file a report names for what `task` printed; `null`: none. */
    readonly outputFile?: (task: string) => string | null
  }) {
    this.#scope = options.scope
    this.#tell = options.tell
    this.#nextId = options.nextId
    this.#outputFile = options.outputFile ?? (() => null)
  }

  /** Whether this process ever had the task `id`. */
  knows(id: string): boolean {
    return this.#all.has(id)
  }

  /** A new task, alive, not playing yet. */
  start(input: {
    readonly toolUse: string
    readonly owner: string | null
    readonly background: boolean
    readonly listed: (id: string) => RunningTask
  }): Effect.Effect<LiveTask> {
    return Effect.gen({ self: this }, function* () {
      const id = this.#nextId()
      const listed = input.listed(id)
      const task: LiveTask = {
        id,
        run: listed.run ?? "",
        toolUse: input.toolUse,
        owner: input.owner,
        listed,
        startedAt: yield* Clock.currentTimeMillis,
        background: input.background,
        ended: false,
        usage: null,
        fiber: null,
        settled: yield* Deferred.make<TaskSettled>(),
      }
      this.#all.set(id, task)
      return task
    })
  }

  /** The tasks that run in the background now, as Claude Code lists them. */
  get running(): ReadonlyArray<RunningTask> {
    return [...this.#all.values()]
      .filter((task) => task.background && !task.ended)
      .map((task) => task.listed)
  }

  /** Tells the list of those that run in the background, as Claude Code does on every change. */
  get tellList(): Effect.Effect<void> {
    return Effect.suspend(() => this.#tell({ _tag: "TasksRunning", tasks: this.running }))
  }

  /**
   * Plays `body` (its steps) in a fiber of the process, then ends the task with what it gives, unless
   * it ended before; `wake` is what Claude Code answers by itself once it ended in the background.
   */
  play(
    task: LiveTask,
    body: Effect.Effect<TaskEnd>,
    wake: Effect.Effect<void> | null,
  ): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const fiber = yield* Effect.forkIn(
        body.pipe(
          Effect.flatMap((end) => this.#finish(task, end, wake)),
          Effect.onExit((exit) => (Exit.isSuccess(exit) ? Effect.void : this.#cut(task, exit))),
        ),
        this.#scope,
      )
      if (!task.ended) task.fiber = fiber
    })
  }

  /**
   * Sends the task that the call `toolUse` started, which runs in the foreground, to the background:
   * its call answers at once and the turn goes on. `false` when no such task runs.
   */
  release(toolUse: string): Effect.Effect<boolean> {
    return Effect.suspend(() => {
      const task = [...this.#all.values()].find(
        (one) => one.toolUse === toolUse && !one.ended && !one.background,
      )
      if (task === undefined) return Effect.succeed(false)
      task.background = true
      return Effect.as(Deferred.succeed(task.settled, { _tag: "Background" }), true)
    })
  }

  /**
   * Stops the task `id`: what it started first, then itself; each tells its end. `false` for a task
   * this process never had; one that already ended stays as it is.
   */
  stop(id: string): Effect.Effect<boolean> {
    return Effect.gen({ self: this }, function* () {
      const task = this.#all.get(id)
      if (task === undefined) return false
      if (task.ended) return true
      // Its own first, then itself: none of them ends otherwise once this started.
      const doomed = [...this.#under(task), task]
      for (const one of doomed) one.ended = true
      for (const one of doomed) if (one.fiber !== null) yield* Fiber.interrupt(one.fiber)
      const now = yield* Clock.currentTimeMillis
      for (const one of doomed) {
        if (one.background) {
          yield* this.#tell(this.#reportOf(one, "stopped", null, now))
        } else {
          yield* this.#tell({
            _tag: "TaskChanged",
            task: one.id,
            run: one.run,
            status: "killed",
            label: null,
            endedAt: now,
            error: null,
            background: null,
          })
          yield* Deferred.succeed(one.settled, { _tag: "Stopped" })
        }
      }
      if (doomed.some((one) => one.background)) yield* this.tellList
      return true
    })
  }

  /** Stops every task that lives, as a turn stopped without `perTaskStopAffordance` does. */
  get stopAll(): Effect.Effect<void> {
    return Effect.suspend(() =>
      Effect.forEach(
        [...this.#all.values()].filter((task) => !task.ended && this.#ownerOf(task) === null),
        (task) => this.stop(task.id),
        { discard: true },
      ),
    )
  }

  /** The task that started `task` and still lives, if any. */
  #ownerOf(task: LiveTask): LiveTask | null {
    const owner = task.owner === null ? undefined : this.#all.get(task.owner)
    return owner === undefined || owner.ended ? null : owner
  }

  /** What `task` started and still lives, the deepest first. */
  #under(task: LiveTask): ReadonlyArray<LiveTask> {
    const children = [...this.#all.values()].filter((one) => one.owner === task.id && !one.ended)
    return children.flatMap((child) => [...this.#under(child), child])
  }

  #reportOf(
    task: LiveTask,
    state: "done" | "failed" | "stopped",
    summary: string | null,
    now: number,
  ): TaskEvent {
    return {
      _tag: "TaskReported",
      task: task.id,
      run: task.run,
      toolUse: task.toolUse,
      status: STATUS[state],
      restart: false,
      summary,
      outputFile: this.#outputFile(task.id),
      usage: task.usage,
      durationMs: now - task.startedAt,
      hidden: false,
    }
  }

  /** `task` ended by itself: in the background, it reports and Claude Code may answer by itself. */
  #finish(task: LiveTask, end: TaskEnd, wake: Effect.Effect<void> | null): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      if (task.ended) return
      task.ended = true
      if (!task.background) {
        yield* Deferred.succeed(task.settled, { _tag: "Ended", state: end.state, text: end.text })
        return
      }
      if (end.state !== "silent") {
        const now = yield* Clock.currentTimeMillis
        yield* this.#tell(this.#reportOf(task, end.state, end.summary, now))
      }
      yield* this.tellList
      if (wake !== null) yield* wake
    })
  }

  /** The fiber of `task` ended otherwise than by its steps or a stop: closed, parked, or a bug. */
  #cut(task: LiveTask, exit: Exit.Exit<unknown, unknown>): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      if (task.ended) return
      task.ended = true
      const cause = Exit.isFailure(exit) ? exit.cause : Cause.empty
      if (!task.background) {
        yield* Deferred.succeed(task.settled, {
          _tag: "Cut",
          cause: Cause.hasInterrupts(cause) ? Cause.interrupt() : Cause.die(Cause.squash(cause)),
        })
        return
      }
      // Closed with its process: nobody is told anything any more.
      if (Cause.hasInterrupts(cause)) return
      const now = yield* Clock.currentTimeMillis
      yield* this.#tell(this.#reportOf(task, "failed", Cause.pretty(cause), now))
      yield* this.tellList
    })
  }
}
