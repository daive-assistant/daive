import { isEnded, Refused, type Session } from "@daive/sdk/contracts"
import { PluginFiles, Runs } from "@daive/sdk/server"
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Queue,
  Ref,
  type Scope,
  Stream,
  SubscriptionRef,
} from "effect"
import { LoopsMessages } from "../../messages.ts"
import { LOOP_LIMITS } from "../../shared/limits.ts"
import { emptyLoop, LoopRun } from "../../shared/loop.ts"

/** An order of mine to a loop that waits (`OrderLoop`). */
export type Order = "now" | "goOn"

/** What a loop waits on now, as an order sees it: a rest `now` ends, or me, whom `goOn` answers. */
export type Waiting = "rest" | "ask" | null

/** What `loops_check` answers Claude: the check's exit, the number Daive reads, the goal, the end of its output. */
export interface CheckAnswer {
  readonly exit: number | null
  readonly value: number | null
  readonly goal: string | null
  readonly output: string
}

/**
 * A loop while its body lives: what it waits on, where my orders go, the session it works in now,
 * and its measure, which `drive` runs under one lock with its own.
 */
export interface LiveLoop {
  readonly waiting: Ref.Ref<Waiting>
  readonly orders: Queue.Queue<Order>
  readonly session: Ref.Ref<string | null>
  readonly measure: Effect.Effect<CheckAnswer, { readonly message: string }>
}

/** What a session that is not the loop's current one reads when it calls `loops_check`. */
export const NOT_CURRENT = "This session is not a loop's current one."

const RUN_ID = /^[\w-]{1,128}$/

/** The file of the run `run`, in the plugin's data: one per run. */
const fileName = (run: string) => `runs/${RUN_ID.test(run) ? run : encodeURIComponent(run)}.json`

/**
 * A loop's file, bounded: `tailsKept` outputs and five of my sentences (its beats are bounded by
 * `withRound`, which folds empty rounds and keeps round 0).
 */
const bounded = (loop: LoopRun): LoopRun => ({
  ...loop,
  tails: loop.tails.slice(-LOOP_LIMITS.tailsKept),
  words: loop.words.slice(-LOOP_LIMITS.wordsKept),
})

/**
 * The loops' state: one file per run (`runs/<run>.json`, `LoopRun` version 1, mode `0o600`, in the
 * plugin's data), and, per live run, what its orders and its measure reach.
 */
export class LoopRuns extends Context.Service<
  LoopRuns,
  {
    /** The loop of `run` as its file holds it; an empty one, started at `startedAt`, when it has none. */
    readonly open: (run: string, startedAt: number) => Effect.Effect<LoopRun>
    /** Changes the loop of `run`, serialized with every other change of it, and tells its watchers. */
    readonly update: (run: string, f: (loop: LoopRun) => LoopRun) => Effect.Effect<LoopRun>
    /** The loop of `run`, at once then on every change; `null` while it is not kept. */
    readonly watch: (run: string) => Stream.Stream<LoopRun | null>
    /** Erases what was kept of `run`. */
    readonly forget: (run: string) => Effect.Effect<void>
    /** Holds `live` as the body of `run` until the scope closes. */
    readonly live: (run: string, live: LiveLoop) => Effect.Effect<void, never, Scope.Scope>
    /** My order to the loop of `run`: refused when it waits for nothing of the kind. */
    readonly order: (run: string, order: Order) => Effect.Effect<void, Refused>
    /** The loop's check now, for its Claude (`loops_check`): under the same lock as its measure. */
    readonly measureFor: (
      run: string | null,
    ) => Effect.Effect<CheckAnswer, { readonly message: string }>
    /** Why `session` may not call `loops_check`, or `null` when it is the working session of a live loop. */
    readonly refusalFor: (session: Session) => Effect.Effect<string | null>
  }
>()("loops/LoopRuns") {
  static readonly layer = Layer.effect(
    LoopRuns,
    Effect.gen(function* () {
      const files = yield* PluginFiles
      const fs = yield* FileSystem.FileSystem
      const runs = yield* Runs
      // Both live in the layer: a reload of the plugin starts them anew.
      const watched = new Map<string, SubscriptionRef.SubscriptionRef<LoopRun | null>>()
      const lives = new Map<string, LiveLoop>()

      const fileOf = (run: string, startedAt = 0) =>
        files
          .file(fileName(run), {
            schema: LoopRun,
            version: 1,
            empty: emptyLoop(run, startedAt),
            mode: 0o600,
          })
          .pipe(Effect.orDie)

      const kept = (run: string) =>
        Effect.gen(function* () {
          const file = yield* fileOf(run)
          const there = yield* fs.exists(file.path).pipe(Effect.orElseSucceed(() => false))
          return there ? yield* file.read : null
        })

      const refOf = (run: string) =>
        Effect.gen(function* () {
          const found = watched.get(run)
          if (found !== undefined) return found
          const ref = yield* SubscriptionRef.make(yield* kept(run))
          const again = watched.get(run)
          if (again !== undefined) return again
          watched.set(run, ref)
          return ref
        })

      const tell = (run: string, loop: LoopRun | null) =>
        Effect.gen(function* () {
          const ref = watched.get(run)
          if (ref !== undefined) yield* SubscriptionRef.set(ref, loop)
        })

      const refused = (key: "order.notWaiting" | "order.notForMe" | "order.ended") =>
        new Refused({ message: LoopsMessages.text(key) })

      return LoopRuns.of({
        open: Effect.fn("loops.LoopRuns.open")(function* (run: string, startedAt: number) {
          const file = yield* fileOf(run, startedAt)
          const loop = yield* file.read
          // A file that was not there yet starts at this run's start.
          if (loop.beats.length === 0 && loop.startedAt === 0) {
            return yield* file.update((one) => ({ ...one, run, startedAt }))
          }
          return loop
        }),
        update: Effect.fn("loops.LoopRuns.update")(function* (
          run: string,
          f: (loop: LoopRun) => LoopRun,
        ) {
          const file = yield* fileOf(run)
          const loop = yield* file.update((one) => bounded(f(one)))
          yield* tell(run, loop)
          return loop
        }),
        watch: (run) =>
          Stream.unwrap(Effect.map(refOf(run), (ref) => SubscriptionRef.changes(ref))),
        forget: Effect.fn("loops.LoopRuns.forget")(function* (run: string) {
          yield* files.remove(fileName(run))
          yield* tell(run, null)
          watched.delete(run)
        }),
        live: Effect.fn("loops.LoopRuns.live")(function* (run: string, live: LiveLoop) {
          lives.set(run, live)
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              if (lives.get(run) === live) lives.delete(run)
            }),
          )
        }),
        order: Effect.fn("loops.LoopRuns.order")(function* (run: string, order: Order) {
          const live = lives.get(run)
          if (live === undefined) {
            const found = yield* runs.get(run).pipe(Effect.option)
            return yield* Option.isNone(found) || isEnded(found.value.status)
              ? refused("order.ended")
              : refused("order.notWaiting")
          }
          // One order per wait: the first takes it, a second finds nothing to do.
          const taken = yield* Ref.modify(
            live.waiting,
            (waiting): [Waiting | "notForMe" | null, Waiting] => {
              if (order === "now") return waiting === "rest" ? ["rest", null] : [null, waiting]
              if (waiting === "ask") return ["ask", null]
              return [waiting === "rest" ? "notForMe" : null, waiting]
            },
          )
          if (taken === null) return yield* refused("order.notWaiting")
          if (taken === "notForMe") return yield* refused("order.notForMe")
          yield* Queue.offer(live.orders, order)
        }),
        measureFor: Effect.fn("loops.LoopRuns.measureFor")(function* (run: string | null) {
          const live = run === null ? undefined : lives.get(run)
          if (live === undefined) return yield* Effect.fail({ message: NOT_CURRENT })
          return yield* live.measure
        }),
        refusalFor: Effect.fn("loops.LoopRuns.refusalFor")(function* (session: Session) {
          const live = session.run === null ? undefined : lives.get(session.run)
          if (live === undefined) return NOT_CURRENT
          const current = yield* Ref.get(live.session)
          return current === session.id ? null : NOT_CURRENT
        }),
      })
    }),
  )
}
