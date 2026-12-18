import { Clock, Context, Effect, Fiber, Layer } from "effect"
import {
  closeTasks,
  emptyBook,
  type Folded,
  foldTasks,
  runningInBackground,
  settleTasks,
  type TaskBook,
  type TaskReport,
  type TaskSignal,
} from "../domain/taskBook.ts"

/** What a signal did to a session's book. */
export interface TaskApplied {
  /** The lines to write in the conversation, before what follows. */
  readonly reports: ReadonlyArray<TaskReport>
  /** How many tasks run in the background now (`Session.background`). */
  readonly background: number
}

/**
 * The books of the sessions' tasks (`domain/taskBook.ts`), one per session this Daive holds, in
 * memory only: internal to the context, never handed on by its `index.ts`. The soft ends are kept
 * by one fiber per book, woken when the next is due.
 */
export class TaskBooks extends Context.Service<
  TaskBooks,
  {
    /** A process of `session` opens: it tells its list again, from none. */
    readonly open: (session: string) => Effect.Effect<void>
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
  }
>()("@daive/core/server/sessions/TaskBooks") {
  static readonly layer = Layer.effect(
    TaskBooks,
    Effect.gen(function* () {
      const scope = yield* Effect.scope
      type Entry = { book: TaskBook; settleAt: number | null; fiber: Fiber.Fiber<void> | null }
      const books = new Map<string, Entry>()

      const held = (session: string): Entry => {
        const found = books.get(session)
        if (found !== undefined) return found
        const fresh: Entry = { book: emptyBook, settleAt: null, fiber: null }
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
            return Effect.as(settleAfter(session, entry, folded.settleAt), folded)
          }),
        )

      const settleAfter = (
        session: string,
        entry: Entry,
        at: number | null,
      ): Effect.Effect<void> =>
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
        open: Effect.fn("sessions.TaskBooks.open")((session) =>
          Effect.sync(() => {
            const entry = held(session)
            entry.book = { ...entry.book, list: null }
          }),
        ),
        apply: (session, signal) =>
          Effect.map(
            fold(session, (book, now) => foldTasks(book, signal, now)),
            (folded): TaskApplied => ({
              reports: folded.reports,
              background: runningInBackground(folded.book),
            }),
          ),
        turnOver: Effect.fn("sessions.TaskBooks.turnOver")(function* (session) {
          yield* fold(session, (book, now) => settleTasks(book, now, true))
        }),
        close: Effect.fn("sessions.TaskBooks.close")(function* (session, cause) {
          if (!books.has(session)) return
          yield* fold(session, (book, now) => closeTasks(book, cause, now))
        }),
        forget: Effect.fn("sessions.TaskBooks.forget")(function* (session) {
          const entry = books.get(session)
          books.delete(session)
          if (entry?.fiber != null) yield* Fiber.interrupt(entry.fiber)
        }),
        book: Effect.fn("sessions.TaskBooks.book")((session) =>
          Effect.sync(() => books.get(session)?.book ?? emptyBook),
        ),
      })
    }),
  )
}
