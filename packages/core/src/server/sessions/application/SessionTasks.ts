import {
  literal,
  Refused,
  SESSION_TASK_LIMITS,
  SessionHoldup,
  SessionsMessages,
  SessionTask,
  type SessionTaskOutput,
  type SessionTasksChange,
  type SessionTaskThread,
  type Text,
} from "@daive/sdk/contracts"
import {
  Clock,
  Context,
  Effect,
  Fiber,
  Layer,
  PubSub,
  Queue,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { Redactor } from "../../platform/index.ts"
import { cleanOutput } from "../domain/commandOutput.ts"
import {
  holdupOf,
  kindOfTask,
  liveDescendants,
  outputFileOf,
  shownTasks,
  taskStanding,
  wentToBackground,
} from "../domain/taskBook.ts"
import { nextSend, type Sent } from "../domain/taskEmitter.ts"
import { nextThread, type SentThread } from "../domain/taskThread.ts"
import { ClaudeCode, type TaskOutputRead } from "../ports/ClaudeCode.ts"
import { HeldSessions } from "./HeldSessions.ts"
import { TaskBooks } from "./TaskBooks.ts"

/** What a session's emitter sent last: its tasks, and what Claude waits on. */
export interface SentTasks {
  readonly tasks: ReadonlyArray<SessionTask>
  readonly holdup: SessionHoldup | null
}

const refused = (message: Text) => new Refused({ message })

/** How often at most a thread is read again, and how many times its last read it waits at least. */
const THREAD_EVERY_MS = 1_000
const THREAD_SLOWER = 10

const cut = (text: string, limit: number) => (text.length > limit ? text.slice(0, limit) : text)

/** The last `limit` characters of `text`: what a command printed last. */
const tail = (text: string, limit: number) =>
  text.length > limit ? text.slice(text.length - limit) : text

/** What there is to read of a task that prints nothing Daive can show, or of one Claude Code lost. */
const NO_OUTPUT: SessionTaskOutput = {
  text: "",
  totalBytes: null,
  truncated: false,
  available: false,
}

/**
 * The tasks of the sessions, as the web and the tree read them, and what I do to them: stop one,
 * send what Claude waits on to the background. The core's alone, as `SessionCommands`: no plugin
 * gets it.
 *
 * - One emitter per session (`domain/taskEmitter.ts`): it looks at the book when it sends, never
 *   when a change is offered; every reader of the session takes its share of what it sent.
 * - Every text of a task comes from Claude, a command or outside: cut to its limit and scrubbed of
 *   every known secret before it leaves.
 * - The controls of a session pass one after the other: a second Stop finds the task ended.
 */
export class SessionTasks extends Context.Service<
  SessionTasks,
  {
    /** The tasks of the session `id`: a reset at once, then each change by key. */
    readonly watch: (id: string) => Stream.Stream<SessionTasksChange, Refused>
    /**
     * What the subagent `task` of the session `id` did, read from what Claude Code keeps, and
     * only while someone reads it: at once, then once it worked again (`SessionTaskThread`).
     */
    readonly thread: (id: string, task: string) => Stream.Stream<SessionTaskThread, Refused>
    /**
     * What the command `task` of the session `id` printed, its last 8 kB: as the process gives it
     * while it lives, else from the file of its report (which Daive reads under the rules of the
     * adapter). Read only when asked: nothing runs while nobody looks.
     */
    readonly output: (id: string, task: string) => Effect.Effect<SessionTaskOutput, Refused>
    /** Stops the task `task` of the session `id`, and first what it started. */
    readonly stop: (id: string, task: string) => Effect.Effect<void, Refused>
    /** Sends what the call `toolUse` of the session `id` runs to the background. */
    readonly background: (id: string, toolUse: string) => Effect.Effect<void, Refused>
    /** What each session's emitter last sent, for the tree. */
    readonly all: SubscriptionRef.SubscriptionRef<ReadonlyMap<string, SentTasks>>
  }
>()("@daive/core/server/sessions/SessionTasks") {
  static readonly layer = Layer.effect(
    SessionTasks,
    Effect.gen(function* () {
      const books = yield* TaskBooks
      const sessions = yield* HeldSessions
      const redactor = yield* Redactor
      const claude = yield* ClaudeCode
      const scope = yield* Effect.scope
      const all = yield* SubscriptionRef.make<ReadonlyMap<string, SentTasks>>(new Map())
      /** One emitter at a time, so that what one sends is never older than what it sent. */
      const sending = yield* Semaphore.make(1)

      /** The controls of one session pass one after the other. */
      const locks = new Map<string, Semaphore.Semaphore>()

      interface Emitter {
        sent: Sent | null
        wakeAt: number | null
        timer: Fiber.Fiber<void> | null
      }
      const emitters = new Map<string, Emitter>()

      /** The book of `session` as it shows, cut and scrubbed. */
      const shownOf = (session: string) =>
        Effect.gen(function* () {
          const book = yield* books.book(session)
          const scrub = yield* redactor.scrubber
          const text = (value: string, limit: number) => cut(scrub(value), limit)
          const maybe = (value: string | null, limit: number) =>
            value === null ? null : text(value, limit)
          const tasks = shownTasks(book).map(
            (task) =>
              new SessionTask({
                ...task,
                label: text(task.label, SESSION_TASK_LIMITS.label),
                detail: maybe(task.detail, SESSION_TASK_LIMITS.detail),
                summary: maybe(task.summary, SESSION_TASK_LIMITS.summary),
                lastTool: maybe(task.lastTool, SESSION_TASK_LIMITS.label),
              }),
          )
          const holdup = holdupOf(book)
          return {
            tasks,
            holdup:
              holdup === null
                ? null
                : new SessionHoldup({
                    ...holdup,
                    label: text(holdup.label, SESSION_TASK_LIMITS.label),
                  }),
          }
        })

      /** Sends what changed of `session`, if it is due; looks again when it will be. */
      const emit = (session: string): Effect.Effect<void> =>
        Effect.gen(function* () {
          let emitter = emitters.get(session)
          if (emitter === undefined) {
            emitter = { sent: null, wakeAt: null, timer: null }
            emitters.set(session, emitter)
          }
          const now = yield* Clock.currentTimeMillis
          const next = nextSend(emitter.sent, yield* shownOf(session), now)
          if (next.change !== null) {
            emitter.sent = next.sent
            const sent: SentTasks = {
              tasks: [...next.sent.tasks.values()],
              holdup: next.sent.holdup,
            }
            yield* SubscriptionRef.update(all, (held) => new Map(held).set(session, sent))
          }
          yield* wakeAt(session, emitter, next.wakeAt)
        })

      const wakeAt = (session: string, emitter: Emitter, at: number | null) =>
        Effect.gen(function* () {
          if (at === emitter.wakeAt && (at === null || emitter.timer !== null)) return
          const previous = emitter.timer
          emitter.timer = null
          emitter.wakeAt = at
          if (previous !== null) yield* Fiber.interrupt(previous)
          if (at === null) return
          emitter.timer = yield* Effect.forkIn(
            Effect.gen(function* () {
              const now = yield* Clock.currentTimeMillis
              if (at > now) yield* Effect.sleep(at - now)
              yield* sending.withPermit(
                Effect.suspend(() => {
                  // Its own wake: it is not interrupted by what it sends.
                  if (emitters.get(session) !== emitter || emitter.wakeAt !== at) return Effect.void
                  emitter.timer = null
                  emitter.wakeAt = null
                  return emit(session)
                }),
              )
            }),
            scope,
          )
        })

      /** Daive let `session` go: so does its emitter. */
      const drop = (session: string) =>
        Effect.gen(function* () {
          const emitter = emitters.get(session)
          emitters.delete(session)
          locks.delete(session)
          if (emitter?.timer != null) yield* Fiber.interrupt(emitter.timer)
          yield* SubscriptionRef.update(all, (held) => {
            if (!held.has(session)) return held
            const next = new Map(held)
            next.delete(session)
            return next
          })
        })

      yield* Effect.forkScoped(
        Stream.runForEach(books.changes, ({ session, gone }) =>
          sending.withPermit(gone ? drop(session) : emit(session)),
        ),
      )

      const locked = <A, E>(id: string, effect: Effect.Effect<A, E>) =>
        Effect.suspend(() => {
          let lock = locks.get(id)
          if (lock === undefined) {
            lock = Semaphore.makeUnsafe(1)
            locks.set(id, lock)
          }
          return lock.withPermit(effect)
        })

      /** Claude Code's words, scrubbed, as a literal. */
      const outside = (message: string) => Effect.map(redactor.scrub(message), literal)

      return SessionTasks.of({
        all,

        watch: (id) =>
          Stream.unwrap(
            Effect.gen(function* () {
              yield* sessions.get(id)
              // The emitter of a session that never had a book sends its empty one now.
              yield* sending.withPermit(
                Effect.suspend(() => (emitters.has(id) ? Effect.void : emit(id))),
              )
              type Held = ReadonlyMap<string, SessionTask> | null
              return SubscriptionRef.changes(all).pipe(
                Stream.map((held) => held.get(id)),
                Stream.takeWhile((sent): sent is SentTasks => sent !== undefined),
                Stream.changesWith((a, b) => a === b),
                Stream.mapAccum(
                  (): Held => null,
                  (before: Held, sent: SentTasks) => {
                    const after = new Map(sent.tasks.map((task) => [task.id, task] as const))
                    if (before === null) {
                      const reset: SessionTasksChange = {
                        reset: true,
                        put: sent.tasks,
                        gone: [],
                        holdup: sent.holdup,
                      }
                      return [after, [reset]] as const
                    }
                    const put = sent.tasks.filter((task) => before.get(task.id) !== task)
                    const gone = [...before.keys()].filter((task) => !after.has(task))
                    const change: SessionTasksChange = {
                      reset: false,
                      put,
                      gone,
                      holdup: sent.holdup,
                    }
                    return [after, [change]] as const
                  },
                ),
              )
            }),
          ),

        thread: (id, task) =>
          Stream.unwrap(
            Effect.gen(function* () {
              yield* sessions.get(id)
              // A task the book does not know (one of before a restart) may still have one.
              const kind = kindOfTask(yield* books.book(id), task)
              if (kind !== null && kind !== "agent") {
                return yield* refused(SessionsMessages.text("taskNoThread"))
              }
              // Listened to before the first read: no move between them is missed. Moves that
              // come while it reads or waits ring once.
              const moves = yield* books.moves
              const bell = yield* Queue.sliding<void>(1)
              yield* Effect.forkScoped(
                Effect.forever(
                  Effect.flatMap(PubSub.take(moves), (move) =>
                    move.session === id && move.task === task
                      ? Queue.offer(bell, undefined)
                      : Effect.void,
                  ),
                ),
              )
              let sent: SentThread | null = null
              let lastAt = 0
              let lastTook = 0
              const read = Effect.gen(function* () {
                const { cwd } = yield* sessions.get(id)
                const start = yield* Clock.currentTimeMillis
                const events = yield* claude.thread(id, cwd, task).pipe(
                  Effect.catch(() =>
                    // Claude Code's words stay out of the log: it is read again at its next move.
                    Effect.as(
                      Effect.logDebug("Claude Code could not read a subagent's thread"),
                      undefined,
                    ),
                  ),
                )
                const end = yield* Clock.currentTimeMillis
                lastAt = start
                lastTook = end - start
                if (events === undefined && sent !== null) return null
                // Nothing kept yet: empty, and open, for it may come later.
                const next = nextThread(sent, events ?? [], end)
                sent = next.sent
                return next.thread
              })
              const paced = Effect.gen(function* () {
                const now = yield* Clock.currentTimeMillis
                const due = lastAt + Math.max(THREAD_EVERY_MS, THREAD_SLOWER * lastTook)
                if (due > now) yield* Effect.sleep(due - now)
                return yield* read
              })
              return Stream.concat(
                Stream.fromEffect(read),
                Stream.mapEffect(Stream.fromQueue(bell), () => paced),
              ).pipe(Stream.filter((thread): thread is SessionTaskThread => thread !== null))
            }),
          ),

        output: Effect.fn("sessions.SessionTasks.output")((id, task) =>
          Effect.gen(function* () {
            yield* sessions.get(id)
            const book = yield* books.book(id)
            const kind = kindOfTask(book, task)
            if (kind === null) return yield* refused(SessionsMessages.text("taskUnknown"))
            // Only a command prints: an agent has a thread, and Claude Code keeps no output for the rest.
            if (kind !== "shell" && kind !== "monitor") return NO_OUTPUT
            // First what the process says while it lives, as the terminal's own view reads it.
            const controls = yield* books.controls(id)
            let read: TaskOutputRead | null =
              controls === null
                ? null
                : yield* controls
                    .taskOutput(task)
                    .pipe(Effect.catch(() => Effect.succeed<TaskOutputRead | null>(null)))
            if (read === null) {
              // Else the file its report named, once it ended or its process went.
              const file = outputFileOf(book, task)
              if (file !== null) {
                const found = yield* claude
                  .outputFile(file)
                  .pipe(Effect.catch(() => Effect.succeed(null)))
                if (found === "refused") {
                  return yield* refused(SessionsMessages.text("outputRefused"))
                }
                read = found
              }
            }
            if (read === null) return NO_OUTPUT
            const scrub = yield* redactor.scrubber
            return {
              text: tail(scrub(cleanOutput(read.output)), SESSION_TASK_LIMITS.outputBytes),
              totalBytes: read.totalBytes,
              truncated: read.truncated,
              available: true,
            } satisfies SessionTaskOutput
          }),
        ),

        stop: Effect.fn("sessions.SessionTasks.stop")((id, task) =>
          locked(
            id,
            Effect.gen(function* () {
              yield* sessions.get(id)
              const book = yield* books.book(id)
              const standing = taskStanding(book, task)
              if (standing === "unknown")
                return yield* refused(SessionsMessages.text("taskUnknown"))
              // Already ended (a second Stop): nothing to do.
              if (standing === "ended") return
              const controls = yield* books.controls(id)
              if (controls === null) return yield* refused(SessionsMessages.text("taskNotOpen"))
              // What it started first, the deepest first; each stop noted before it is asked.
              for (const child of liveDescendants(book, task)) {
                yield* books.apply(id, { _tag: "StopAsked", task: child })
                yield* Effect.ignore(controls.stopTask(child))
              }
              yield* books.apply(id, { _tag: "StopAsked", task })
              yield* controls.stopTask(task).pipe(
                Effect.catch((error) =>
                  Effect.gen(function* () {
                    // Ended meanwhile: what was asked happened.
                    if (taskStanding(yield* books.book(id), task) !== "alive") return
                    const said = yield* outside(error.message)
                    return yield* refused(SessionsMessages.text("taskNotStopped", { error: said }))
                  }),
                ),
              )
            }),
          ),
        ),

        background: Effect.fn("sessions.SessionTasks.background")((id, toolUse) =>
          locked(
            id,
            Effect.gen(function* () {
              yield* sessions.get(id)
              const controls = yield* books.controls(id)
              if (controls === null) {
                return yield* refused(SessionsMessages.text("taskNotForeground"))
              }
              const moved = yield* controls
                .background(toolUse)
                .pipe(
                  Effect.catch(() =>
                    Effect.fail(refused(SessionsMessages.text("taskNoBackground"))),
                  ),
                )
              if (moved) return
              // Claude Code says no, but it went there already: that is what was asked.
              if (wentToBackground(yield* books.book(id), toolUse)) return
              return yield* refused(SessionsMessages.text("taskNotForeground"))
            }),
          ),
        ),
      })
    }),
  )
}
