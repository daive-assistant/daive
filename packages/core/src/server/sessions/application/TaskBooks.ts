import { Clock, Context, Effect, Fiber, Layer, PubSub, type Scope, Stream } from "effect"
import {
  closeTasks,
  emptyBook,
  type Folded,
  foldTasks,
  movedTaskOf,
  runningInBackground,
  settleTasks,
  type TaskBook,
  type TaskReport,
  type TaskSignal,
} from "../domain/taskBook.ts"
import type { ClaudeCodeError, TaskOutputRead } from "../ports/ClaudeCode.ts"

/** What a signal did to a session's book. */
export interface TaskApplied {
  /** The lines to write in the conversation, before what follows. */
  readonly reports: ReadonlyArray<TaskReport>
  /** How many tasks run in the background now (`Session.background`). */
  readonly background: number
}

/** What the process of a session lets Daive do to its tasks (`Conversation`'s own). */
export interface TaskControls {
  readonly stopTask: (task: string) => Effect.Effect<void, ClaudeCodeError>
  readonly background: (toolUse: string) => Effect.Effect<boolean, ClaudeCodeError>
  readonly taskOutput: (task: string) => Effect.Effect<TaskOutputRead | null, ClaudeCodeError>
}

/** A book that changed (`gone`: Daive let its session go). */
export interface BookChanged {
  readonly session: string
  readonly gone: boolean
}

/** A task of `session` that worked: its thread may show more. */
export interface TaskMoved {
  readonly session: string
  readonly task: string
}

/**
 * The books of the sessions' tasks (`domain/taskBook.ts`), one per session this Daive holds, in
 * memory only: internal to the context, never handed on by its `index.ts`. The soft ends are kept
 * by one fiber per book, woken when the next is due.
 */
export class TaskBooks extends Context.Service<
  TaskBooks,
  {
    /** A process of `session` opens, with what it lets Daive do: it tells its list again, from none. */
    readonly open: (session: string, controls: TaskControls) => Effect.Effect<void>
    /** Folds what the process of `session` told; its reports are the caller's to write. */
    readonly apply: (session: string, signal: TaskSignal) => Effect.Effect<TaskApplied>
    /** The turn of `session` ended: what Claude still waited on in it ended with it. */
    readonly turnOver: (session: string) => Effect.Effect<void>
    /** The process of `session` closed: whatever lived in it ended, `me` when I closed it. */
    readonly close: (session: string, cause: "me" | "closed") => Effect.Effect<void>
    /** Daive lets `session` go: its book goes too. */
    readonly forget: (session: string) => Effect.Effect<void>
    /** The book of `session` as it is now; an empty one when it has none. */
    readonly book: (session: string) => Effect.Effect<TaskBook>
    /** What the open process of `session` lets Daive do; `null` while none is open. */
    readonly controls: (session: string) => Effect.Effect<TaskControls | null>
    /** Each book that changed, from now on: what it shows, or that it went. */
    readonly changes: Stream.Stream<BookChanged>
    /** Each task that worked, from the moment of the call on, until the scope closes. */
    readonly moves: Effect.Effect<PubSub.Subscription<TaskMoved>, never, Scope.Scope>
  }
>()("@daive/core/server/sessions/TaskBooks") {
  static readonly layer = Layer.effect(
    TaskBooks,
    Effect.gen(function* () {
      const scope = yield* Effect.scope
      type Entry = {
        book: TaskBook
        settleAt: number | null
        fiber: Fiber.Fiber<void> | null
        controls: TaskControls | null
      }
      const books = new Map<string, Entry>()
      const changed = yield* PubSub.unbounded<BookChanged>()
      const moved = yield* PubSub.unbounded<TaskMoved>()

      const held = (session: string): Entry => {
        const found = books.get(session)
        if (found !== undefined) return found
        const fresh: Entry = { book: emptyBook, settleAt: null, fiber: null, controls: null }
        books.set(session, fresh)
        return fresh
      }

      /**
       * Folds the book of `session` at once, read and written in one step, then wakes the fiber of
       * the soft ends when the next is due.
       */
      const fold = (
        session: string,
        step: (book: TaskBook, now: number) => Folded,
      ): Effect.Effect<Folded> =>
        Effect.flatMap(Clock.currentTimeMillis, (now) =>
          Effect.suspend(() => {
            const entry = held(session)
            const folded = step(entry.book, now)
            entry.book = folded.book
            const told =
              folded.change === "none"
                ? Effect.void
                : PubSub.publish(changed, { session, gone: false })
            return Effect.as(
              Effect.andThen(told, settleAfter(session, entry, folded.settleAt)),
              folded,
            )
          }),
        )

      const settleAfter = (session: string, entry: Entry, at: number | null): Effect.Effect<void> =>
        Effect.gen(function* () {
          if (at === entry.settleAt) return
          entry.settleAt = at
          const previous = entry.fiber
          entry.fiber = null
          if (previous !== null) yield* Fiber.interrupt(previous)
          if (at === null || books.get(session) !== entry) return
          entry.fiber = yield* Effect.forkIn(
            Effect.gen(function* () {
              const now = yield* Clock.currentTimeMillis
              if (at > now) yield* Effect.sleep(at - now)
              if (books.get(session) !== entry || entry.settleAt !== at) return
              entry.fiber = null
              entry.settleAt = null
              yield* fold(session, (book, later) => settleTasks(book, later, false))
            }),
            scope,
          )
        })

      return TaskBooks.of({
        open: Effect.fn("sessions.TaskBooks.open")((session, controls) =>
          Effect.sync(() => {
            const entry = held(session)
            entry.book = { ...entry.book, list: null }
            entry.controls = controls
          }),
        ),
        apply: (session, signal) =>
          Effect.gen(function* () {
            const folded = yield* fold(session, (book, now) => foldTasks(book, signal, now))
            const task = movedTaskOf(folded.book, signal)
            if (task !== null) yield* PubSub.publish(moved, { session, task })
            return {
              reports: folded.reports,
              background: runningInBackground(folded.book),
            } satisfies TaskApplied
          }),
        turnOver: Effect.fn("sessions.TaskBooks.turnOver")(function* (session) {
          yield* fold(session, (book, now) => settleTasks(book, now, true))
        }),
        close: Effect.fn("sessions.TaskBooks.close")(function* (session, cause) {
          const entry = books.get(session)
          if (entry === undefined) return
          entry.controls = null
          yield* fold(session, (book, now) => closeTasks(book, cause, now))
        }),
        forget: Effect.fn("sessions.TaskBooks.forget")(function* (session) {
          const entry = books.get(session)
          books.delete(session)
          if (entry?.fiber != null) yield* Fiber.interrupt(entry.fiber)
          yield* PubSub.publish(changed, { session, gone: true })
        }),
        book: Effect.fn("sessions.TaskBooks.book")((session) =>
          Effect.sync(() => books.get(session)?.book ?? emptyBook),
        ),
        controls: Effect.fn("sessions.TaskBooks.controls")((session) =>
          Effect.sync(() => books.get(session)?.controls ?? null),
        ),
        changes: Stream.fromPubSub(changed),
        moves: PubSub.subscribe(moved),
      })
    }),
  )
}
