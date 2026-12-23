import { join } from "node:path"
import {
  CORE_EVENTS_OWNER,
  type EventScope,
  Refused,
  Run,
  RunIndexLine,
  RunMessages,
} from "@daive/sdk/contracts"
import {
  Clock,
  Context,
  Effect,
  type Fiber,
  FileSystem,
  Layer,
  Schema,
  Semaphore,
  SubscriptionRef,
} from "effect"
import { Links, worktreeRef } from "../../catalog/index.ts"
import { Events } from "../../events/index.ts"
import { Home, Redactor } from "../../platform/index.ts"
import { entersNotice, noticeOf } from "../domain/notices.ts"
import { runEventsOf, runScopeOf } from "../domain/runEvents.ts"
import { runFileV1toV2, runsIndexV1toV2 } from "../domain/runMigrations.ts"
import {
  branchOf,
  childWaitOf,
  indexOf,
  repairedHold,
  scrubbedRun,
  targetRefsOf,
  withChildWait,
} from "../domain/runRecord.ts"
import { RunNotices } from "../ports/RunNotices.ts"

/** Where a run's `produced` links start: its targets, and its worktree when it has one. */
const sourcesOf = (run: Run) => {
  const { workspace } = run.placement
  const branch = branchOf(run)
  return [
    ...targetRefsOf(run),
    ...(workspace === null || branch === null ? [] : [worktreeRef(workspace, branch)]),
  ]
}

/** `runs.json`: the index, newest first. */
export const RUNS_INDEX_FILE = "runs.json"
/** The folder of the run files and logs. */
export const RUNS_FOLDER = "runs"

const IndexFile = Schema.Struct({ version: Schema.Literal(2), runs: Schema.Array(RunIndexLine) })
const RunFile = Schema.Struct({ version: Schema.Literal(2), run: Schema.NullOr(Run) })

/**
 * Version 2: a run carries its `Grant`, and `launchedBy` only tells (no `attended`, no `approved`).
 * An older Daive that opens either file stops (`HomeFileTooNew`) rather than set it aside.
 */
export const INDEX_SPEC = {
  schema: IndexFile,
  version: 2,
  migrations: { 1: runsIndexV1toV2 },
  empty: { version: 2, runs: [] },
} as const
export const RUN_SPEC = {
  schema: RunFile,
  version: 2,
  migrations: { 1: runFileV1toV2 },
  empty: { version: 2, run: null },
} as const

/** Whether a child's wait on its parent changed from `before` to `after`. */
const childWaitChanged = (before: Run | undefined, after: Run): boolean => {
  const was = before === undefined ? null : childWaitOf(before)
  const is = childWaitOf(after)
  return (was === null) !== (is === null)
}

/**
 * The runs Daive keeps: in memory, each in `runs/<id>.json`, indexed in `runs.json`. Every change
 * is scrubbed of the vault's secrets (its error, its outputs, its waits' reasons: `scrubbedRun`),
 * written, puts its `produced` links, tells the person when the run enters a status that has a
 * notice (`RunNotices`), records what happened to it as events (`core.run.*`), and only then is
 * served (`runs`): what is watched is on disk and recorded already. Changes are made one at a time.
 * A child's wait for me is then put on its parent (`Wait.Child`). Also holds the fibers of the runs
 * under way, so that Stop can interrupt them.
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
    /**
     * Adds new runs at once (a batch): each its file, then the index written once, and served
     * together. Gives them as kept.
     */
    readonly putMany: (runs: ReadonlyArray<Run>) => Effect.Effect<ReadonlyArray<Run>>
    /** Changes the run `id`; its `updatedAt` is set when something changed. */
    readonly update: (id: string, f: (run: Run, now: number) => Run) => Effect.Effect<Run, Refused>
    /**
     * The folder of the run `id`'s own (`runs/<id>`), created on first use: where one that works in
     * no workspace runs. It goes with the run.
     */
    readonly folder: (id: string) => Effect.Effect<string>
    /** The fiber of the run under way, interrupted by Stop. */
    readonly track: (id: string, fiber: Fiber.Fiber<unknown, unknown>) => Effect.Effect<void>
    readonly fiberOf: (id: string) => Effect.Effect<Fiber.Fiber<unknown, unknown> | undefined>
    readonly untrack: (id: string) => Effect.Effect<void>
    /**
     * Takes the runs `ids` away (a purge): from memory, their files and folders, their lines in the
     * index and their `produced` links. Gives those it held. Their logs are `RunLog.forget`'s.
     */
    readonly remove: (ids: ReadonlyArray<string>) => Effect.Effect<ReadonlyArray<Run>>
  }
>()("@daive/core/server/runs/RunStore") {
  static readonly layer = Layer.effect(
    RunStore,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* Home
      const links = yield* Links
      const notices = yield* RunNotices
      const events = yield* Events
      const redactor = yield* Redactor
      yield* home.folder(RUNS_FOLDER)
      const index = yield* Effect.orDie(home.file(RUNS_INDEX_FILE, INDEX_SPEC))
      const removeFolder = (id: string) =>
        fs
          .remove(join(home.directory, RUNS_FOLDER, id), { recursive: true, force: true })
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning(`The folder of run ${id} could not be removed`, error.reason._tag),
            ),
          )
      const fileOf = (id: string) => Effect.orDie(home.file(`${RUNS_FOLDER}/${id}.json`, RUN_SPEC))

      // What was kept: every run of the index whose file can be read.
      const kept = new Map<string, Run>()
      for (const line of (yield* index.read).runs) {
        const { run } = yield* Effect.flatMap(fileOf(line.id), (file) => file.read)
        // A queued run kept with no hold waits for its turn by its creation.
        if (run !== null) kept.set(run.id, repairedHold(run))
      }
      const runs = yield* SubscriptionRef.make<ReadonlyMap<string, Run>>(kept)
      const fibers = new Map<string, Fiber.Fiber<unknown, unknown>>()
      /**
       * One change at a time, whole: what it writes, notifies and records, then what it serves.
       * Never interrupted half way, so that the file, the events and what is served agree.
       */
      const writing = yield* Semaphore.make(1)
      const serialized = <A, E>(effect: Effect.Effect<A, E>) =>
        Effect.uninterruptible(writing.withPermits(1)(effect))

      const putLinks = (run: Run) =>
        Effect.forEach(
          run.produced,
          (made) => links.putProduced(run.id, sourcesOf(run), { kind: made.kind, id: made.id }),
          { discard: true },
        )
      // `produced` links survive a restart: they are put again from what was kept.
      yield* Effect.forEach(kept.values(), putLinks, { discard: true })

      /** Writes `run`'s file and the index of `all`, the runs as they will be served. */
      const persist = (run: Run, all: ReadonlyMap<string, Run>) =>
        Effect.gen(function* () {
          yield* Effect.flatMap(fileOf(run.id), (file) => file.write({ version: 2, run }))
          yield* index.write({ version: 2, runs: indexOf(all.values()) })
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
      const record = (before: Run | undefined, after: Run, all: ReadonlyMap<string, Run>) =>
        Effect.gen(function* () {
          const happened = runEventsOf(before, after)
          if (happened.length === 0) return
          const scope = runScopeOf(all, after)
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

      /**
       * `after`, scrubbed already, kept (`before` is `undefined` for a new run): written, its links
       * put, told, recorded, then served. Under `writing`.
       */
      const keep = (current: ReadonlyMap<string, Run>, before: Run | undefined, after: Run) =>
        Effect.gen(function* () {
          const next = new Map(current).set(after.id, after)
          yield* persist(after, next)
          if (after.produced.length !== (before?.produced.length ?? 0)) yield* putLinks(after)
          yield* notifyOf(before, after)
          yield* record(before, after, next)
          yield* SubscriptionRef.set(runs, next)
        })

      const update = Effect.fn("runs.RunStore.update")(function* (
        id: string,
        f: (run: Run, now: number) => Run,
      ): Effect.fn.Return<Run, Refused> {
        const result = yield* serialized(
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const current = yield* SubscriptionRef.get(runs)
            const before = current.get(id)
            if (before === undefined) return null
            const after = scrubbedRun(before, f(before, now), yield* redactor.scrubber)
            if (after !== before) yield* keep(current, before, after)
            return { before, after }
          }),
        )
        if (result === null) return yield* Effect.fail(unknown(id))
        const { before, after } = result
        // Outside `writing`: it changes the parent, one more change.
        if (after !== before) yield* mirror(before, after)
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
          return yield* serialized(
            Effect.gen(function* () {
              const kept = scrubbedRun(undefined, run, yield* redactor.scrubber)
              yield* keep(yield* SubscriptionRef.get(runs), undefined, kept)
              return kept
            }),
          )
        }),
        putMany: Effect.fn("runs.RunStore.putMany")(function* (added: ReadonlyArray<Run>) {
          return yield* serialized(
            Effect.gen(function* () {
              if (added.length === 0) return []
              const scrub = yield* redactor.scrubber
              const kept = added.map((run) => scrubbedRun(undefined, run, scrub))
              const next = new Map(yield* SubscriptionRef.get(runs))
              for (const run of kept) next.set(run.id, run)
              for (const run of kept) {
                yield* Effect.flatMap(fileOf(run.id), (file) => file.write({ version: 2, run }))
              }
              yield* index.write({ version: 2, runs: indexOf(next.values()) })
              for (const run of kept) {
                if (run.produced.length > 0) yield* putLinks(run)
                yield* notifyOf(undefined, run)
                yield* record(undefined, run, next)
              }
              yield* SubscriptionRef.set(runs, next)
              return kept
            }),
          )
        }),
        update,
        folder: Effect.fn("runs.RunStore.folder")((id: string) =>
          home.folder(`${RUNS_FOLDER}/${id}`),
        ),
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
          return yield* serialized(
            Effect.gen(function* () {
              const current = yield* SubscriptionRef.get(runs)
              const removed = ids.flatMap((id) => {
                const run = current.get(id)
                return run === undefined ? [] : [run]
              })
              if (removed.length === 0) return removed
              const next = new Map(current)
              for (const run of removed) next.delete(run.id)
              yield* index.write({ version: 2, runs: indexOf(next.values()) })
              yield* Effect.forEach(
                removed,
                (run) =>
                  Effect.andThen(
                    Effect.andThen(
                      home.remove(`${RUNS_FOLDER}/${run.id}.json`),
                      run.placement.workspace === null ? removeFolder(run.id) : Effect.void,
                    ),
                    links.dropProduced(run.id),
                  ),
                { discard: true },
              )
              yield* SubscriptionRef.set(runs, next)
              return removed
            }),
          )
        }),
      })
    }),
  )
}
