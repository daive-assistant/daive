import {
  CORE_EVENTS_OWNER,
  type EventScope,
  Refused,
  Run,
  RunIndexLine,
  RunMessages,
} from "@daive/sdk/contracts"
import { Clock, Context, Effect, type Fiber, Layer, Schema, SubscriptionRef } from "effect"
import { Links, worktreeRef } from "../../catalog/index.ts"
import { Events } from "../../events/index.ts"
import { Home } from "../../platform/index.ts"
import { entersNotice, noticeOf } from "../domain/notices.ts"
import { runEventsOf, runScopeOf } from "../domain/runEvents.ts"
import { branchOf, childWaitOf, indexOf, targetRefsOf, withChildWait } from "../domain/runRecord.ts"
import { RunNotices } from "../ports/RunNotices.ts"

/** Where a run's `produced` links start: its targets, and its worktree when it has one. */
const sourcesOf = (run: Run) => {
  const branch = branchOf(run)
  return [
    ...targetRefsOf(run),
    ...(branch === null ? [] : [worktreeRef(run.placement.workspace, branch)]),
  ]
}

/** `runs.json`: the index, newest first. */
export const RUNS_INDEX_FILE = "runs.json"
/** The folder of the run files and logs. */
export const RUNS_FOLDER = "runs"

const IndexFile = Schema.Struct({ version: Schema.Literal(1), runs: Schema.Array(RunIndexLine) })
const RunFile = Schema.Struct({ version: Schema.Literal(1), run: Schema.NullOr(Run) })

const INDEX_SPEC = {
  schema: IndexFile,
  version: 1,
  empty: { version: 1, runs: [] },
} as const
const RUN_SPEC = { schema: RunFile, version: 1, empty: { version: 1, run: null } } as const

/** Whether a child's wait on its parent changed from `before` to `after`. */
const childWaitChanged = (before: Run | undefined, after: Run): boolean => {
  const was = before === undefined ? null : childWaitOf(before)
  const is = childWaitOf(after)
  return (was === null) !== (is === null)
}

/**
 * The runs Daive keeps: in memory, each in `runs/<id>.json`, indexed in `runs.json`. Every change
 * is written at once, puts its `produced` links, tells the person when the run enters a status
 * that has a notice (`RunNotices`), puts a child's wait for me on its parent (`Wait.Child`), and
 * records what happened to it as events (`core.run.*`). Also holds the fibers of the runs under
 * way, so that Stop can interrupt them.
 */
export class RunStore extends Context.Service<
  RunStore,
  {
    readonly runs: SubscriptionRef.SubscriptionRef<ReadonlyMap<string, Run>>
    readonly get: (id: string) => Effect.Effect<Run, Refused>
    /**
     * The scope of what happens in the run `id` (its root, the chain it is part of), as its own
     * events have it; `null` for an id that names no run.
     */
    readonly scopeOf: (id: string) => Effect.Effect<EventScope | null>
    /** Adds a new run. */
    readonly put: (run: Run) => Effect.Effect<Run>
    /** Changes the run `id`; its `updatedAt` is set when something changed. */
    readonly update: (id: string, f: (run: Run, now: number) => Run) => Effect.Effect<Run, Refused>
    /** The fiber of the run under way, interrupted by Stop. */
    readonly track: (id: string, fiber: Fiber.Fiber<unknown, unknown>) => Effect.Effect<void>
    readonly fiberOf: (id: string) => Effect.Effect<Fiber.Fiber<unknown, unknown> | undefined>
    readonly untrack: (id: string) => Effect.Effect<void>
    /**
     * Takes the runs `ids` away (a purge): from memory, their files, their lines in the index and
     * their `produced` links. Gives those it held. Their logs are `RunLog.forget`'s.
     */
    readonly remove: (ids: ReadonlyArray<string>) => Effect.Effect<ReadonlyArray<Run>>
  }
>()("@daive/core/server/runs/RunStore") {
  static readonly layer = Layer.effect(
    RunStore,
    Effect.gen(function* () {
      const home = yield* Home
      const links = yield* Links
      const notices = yield* RunNotices
      const events = yield* Events
      yield* home.folder(RUNS_FOLDER)
      const index = yield* Effect.orDie(home.file(RUNS_INDEX_FILE, INDEX_SPEC))
      const fileOf = (id: string) => Effect.orDie(home.file(`${RUNS_FOLDER}/${id}.json`, RUN_SPEC))

      // What was kept: every run of the index whose file can be read.
      const kept = new Map<string, Run>()
      for (const line of (yield* index.read).runs) {
        const { run } = yield* Effect.flatMap(fileOf(line.id), (file) => file.read)
        if (run !== null) kept.set(run.id, run)
      }
      const runs = yield* SubscriptionRef.make<ReadonlyMap<string, Run>>(kept)
      const fibers = new Map<string, Fiber.Fiber<unknown, unknown>>()

      const putLinks = (run: Run) =>
        Effect.forEach(
          run.produced,
          (made) => links.putProduced(run.id, sourcesOf(run), { kind: made.kind, id: made.id }),
          { discard: true },
        )
      // `produced` links survive a restart: they are put again from what was kept.
      yield* Effect.forEach(kept.values(), putLinks, { discard: true })

      const persist = (run: Run) =>
        Effect.gen(function* () {
          yield* Effect.flatMap(fileOf(run.id), (file) => file.write({ version: 1, run }))
          const all = (yield* SubscriptionRef.get(runs)).values()
          yield* index.write({ version: 1, runs: indexOf(all) })
        })

      const notifyOf = (before: Run | undefined, after: Run) =>
        Effect.gen(function* () {
          if (!entersNotice(before, after)) return
          const notice = noticeOf(after)
          if (notice !== null) yield* notices.notify(notice)
        })

      /**
       * What happened to the run, as events: scoped by the run (its parent for a step's launch and
       * return) and its root, trusted as the run is.
       */
      const record = (before: Run | undefined, after: Run) =>
        Effect.gen(function* () {
          const happened = runEventsOf(before, after)
          if (happened.length === 0) return
          const scope = runScopeOf(yield* SubscriptionRef.get(runs), after)
          for (const one of happened) {
            yield* events
              .dispatch({
                name: one.name,
                data: one.data,
                source: { owner: CORE_EVENTS_OWNER, ref: after.id, href: `/runs/${after.id}` },
                trust: after.readOutside ? "outside" : "own",
                scope: { ...scope, run: one.about },
              })
              .pipe(
                // Its data is cut to fit, never refused for its size: a refusal is a bug of the
                // core's kinds, said loud.
                Effect.catch((refused) =>
                  Effect.logError(`The core's event ${one.name} of a run was refused`, refused),
                ),
              )
          }
        })

      const unknown = (id: string) => new Refused({ message: RunMessages.text("unknown", { id }) })

      /** The parent of `child` carries its wait for me, or no longer does. */
      const mirror = (before: Run | undefined, child: Run): Effect.Effect<void> =>
        child.parent === null || !childWaitChanged(before, child)
          ? Effect.void
          : Effect.ignore(update(child.parent, (parent, now) => withChildWait(parent, child, now)))

      const update = Effect.fn("runs.RunStore.update")(function* (
        id: string,
        f: (run: Run, now: number) => Run,
      ): Effect.fn.Return<Run, Refused> {
        const now = yield* Clock.currentTimeMillis
        const result = yield* SubscriptionRef.modify(runs, (current) => {
          const before = current.get(id)
          if (before === undefined) return [null, current] as const
          const after = f(before, now)
          if (after === before) return [{ before, after }, current] as const
          return [{ before, after }, new Map(current).set(id, after)] as const
        })
        if (result === null) return yield* Effect.fail(unknown(id))
        const { before, after } = result
        if (after !== before) {
          yield* persist(after)
          if (after.produced.length !== before.produced.length) yield* putLinks(after)
          yield* notifyOf(before, after)
          yield* record(before, after)
          yield* mirror(before, after)
        }
        return after
      })

      return RunStore.of({
        runs,
        scopeOf: Effect.fn("runs.RunStore.scopeOf")(function* (id: string) {
          const all = yield* SubscriptionRef.get(runs)
          const run = all.get(id)
          return run === undefined ? null : runScopeOf(all, run)
        }),
        get: Effect.fn("runs.RunStore.get")(function* (id: string) {
          const run = (yield* SubscriptionRef.get(runs)).get(id)
          return run === undefined ? yield* Effect.fail(unknown(id)) : run
        }),
        put: Effect.fn("runs.RunStore.put")(function* (run: Run) {
          yield* SubscriptionRef.update(runs, (current) => new Map(current).set(run.id, run))
          yield* persist(run)
          yield* notifyOf(undefined, run)
          yield* record(undefined, run)
          return run
        }),
        update,
        track: Effect.fn("runs.RunStore.track")(
          (id: string, fiber: Fiber.Fiber<unknown, unknown>) =>
            Effect.sync(() => void fibers.set(id, fiber)),
        ),
        fiberOf: Effect.fn("runs.RunStore.fiberOf")((id: string) =>
          Effect.sync(() => fibers.get(id)),
        ),
        untrack: Effect.fn("runs.RunStore.untrack")((id: string) =>
          Effect.sync(() => void fibers.delete(id)),
        ),
        remove: Effect.fn("runs.RunStore.remove")(function* (ids: ReadonlyArray<string>) {
          const removed = yield* SubscriptionRef.modify(runs, (current) => {
            const gone = ids.flatMap((id) => {
              const run = current.get(id)
              return run === undefined ? [] : [run]
            })
            if (gone.length === 0) return [gone, current] as const
            const next = new Map(current)
            for (const run of gone) next.delete(run.id)
            return [gone, next] as const
          })
          if (removed.length === 0) return removed
          const all = (yield* SubscriptionRef.get(runs)).values()
          yield* index.write({ version: 1, runs: indexOf(all) })
          yield* Effect.forEach(
            removed,
            (run) =>
              Effect.andThen(
                home.remove(`${RUNS_FOLDER}/${run.id}.json`),
                links.dropProduced(run.id),
              ),
            { discard: true },
          )
          return removed
        }),
      })
    }),
  )
}
