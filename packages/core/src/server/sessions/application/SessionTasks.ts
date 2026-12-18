import {
  literal,
  Refused,
  SESSION_TASK_LIMITS,
  SessionHoldup,
  SessionsMessages,
  SessionTask,
  type SessionTasksChange,
  type Text,
} from "@daive/sdk/contracts"
import { Clock, Context, Effect, Fiber, Layer, Semaphore, Stream, SubscriptionRef } from "effect"
import { Redactor } from "../../platform/index.ts"
import {
  holdupOf,
  liveDescendants,
  shownTasks,
  taskStanding,
  wentToBackground,
} from "../domain/taskBook.ts"
import { nextSend, type Sent } from "../domain/taskEmitter.ts"
import { HeldSessions } from "./HeldSessions.ts"
import { TaskBooks } from "./TaskBooks.ts"

/** What a session's emitter sent last: its tasks, and what Claude waits on. */
export interface SentTasks {
  readonly tasks: ReadonlyArray<SessionTask>
  readonly holdup: SessionHoldup | null
}

const refused = (message: Text) => new Refused({ message })

const cut = (text: string, limit: number) => (text.length > limit ? text.slice(0, limit) : text)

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
