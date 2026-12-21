import type { Run } from "@daive/sdk/contracts"
import { Clock, Context, Effect, Layer, Schedule, Stream, SubscriptionRef } from "effect"
import { Catalog } from "../../catalog/index.ts"
import { Preferences } from "../../settings/index.ts"
import { WouldDos } from "../../shadow/index.ts"
import { GitSnapshots } from "../../workspaces/index.ts"
import { checkStampKey } from "../domain/checkStamps.ts"
import { purgeable } from "../domain/retention.ts"
import { CheckFiles } from "./CheckFiles.ts"
import { REATTACH_WAIT } from "./Launcher.ts"
import { RunLog } from "./RunLog.ts"
import { RunSteps } from "./RunSteps.ts"
import { RunStore } from "./RunStore.ts"

/** How often ended runs are purged, once at start too. */
export const PURGE_EVERY = "1 day"

/**
 * The runs Daive keeps for a settable time (`Preferences.runs.keepDays`, 30 days by default). Once
 * at start, every day after, and when the setting changes, the families of runs that all ended
 * more than that ago (`purgeable`) are deleted: their file, their log, their step journal, what a dry run held
 * (`WouldDos`), what their checks kept and the stamps they took, their line in the index,
 * their `produced` links; then each one's kind forgets what it kept of it (`ActionKind.forget`),
 * once that kind is registered (after a start, the plugins load after the core: it waits for them
 * as `reattach` does).
 */
export class RunRetention extends Context.Service<
  RunRetention,
  {
    /** Purges now; gives the ids of the runs deleted. */
    readonly purge: Effect.Effect<ReadonlyArray<string>>
  }
>()("@daive/core/server/runs/RunRetention") {
  static readonly layer = Layer.effect(
    RunRetention,
    Effect.gen(function* () {
      const store = yield* RunStore
      const log = yield* RunLog
      const steps = yield* RunSteps
      const wouldDos = yield* WouldDos
      const checkFiles = yield* CheckFiles
      const snapshots = yield* GitSnapshots
      const preferences = yield* Preferences
      const catalog = yield* Catalog
      const layerScope = yield* Effect.scope

      /** The kind of `runs` (one kind) forgets each of them, once it is registered. */
      const forgetAll = (kind: string, runs: ReadonlyArray<Run>) =>
        Effect.gen(function* () {
          const first = runs[0]
          if (first === undefined) return
          yield* catalog.snapshot.pipe(
            Stream.filter((snapshot) => snapshot.actionKinds.some((it) => it.kind === kind)),
            Stream.runHead,
            Effect.timeoutOption(REATTACH_WAIT),
          )
          const found = yield* Effect.option(catalog.kindOf(first.subject))
          if (found._tag === "None" || found.value.forget === undefined) return
          const forget = found.value.forget
          yield* Effect.forEach(
            runs,
            (run) =>
              forget(run.id).pipe(
                Effect.catchCause((cause) =>
                  Effect.logWarning(`The kind ${kind} could not forget run ${run.id}`, cause),
                ),
              ),
            { discard: true },
          )
        })

      const purge = Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const { keepDays } = (yield* preferences.get).runs
        const expired = purgeable((yield* SubscriptionRef.get(store.runs)).values(), now, keepDays)
        if (expired.length === 0) return []
        const removed = yield* store.remove(expired.map((run) => run.id))
        yield* Effect.forEach(
          removed,
          (run) =>
            Effect.andThen(
              Effect.andThen(log.forget(run.id), steps.forget(run.id)),
              Effect.andThen(
                run.grant.shadow ? wouldDos.forget(run.id) : Effect.void,
                Effect.andThen(checkFiles.forget(run.id), snapshots.forget(checkStampKey(run.id))),
              ),
            ),
          { discard: true },
        )
        const byKind = new Map<string, Array<Run>>()
        for (const run of removed) {
          byKind.set(run.subject.kind, [...(byKind.get(run.subject.kind) ?? []), run])
        }
        yield* Effect.forEach(
          byKind,
          ([kind, runs]) => Effect.forkIn(forgetAll(kind, runs), layerScope),
          { discard: true },
        )
        yield* Effect.logInfo(`${removed.length} runs ended more than ${keepDays} days ago deleted`)
        return removed.map((run) => run.id)
      })

      const purgeLogged = purge.pipe(
        Effect.catchCause((cause) =>
          Effect.as(Effect.logWarning("A purge of runs failed", cause), []),
        ),
      )

      yield* Effect.forkIn(
        purgeLogged.pipe(Effect.repeat(Schedule.spaced(PURGE_EVERY))),
        layerScope,
      )
      yield* Effect.forkIn(
        preferences.changes.pipe(
          Stream.map((current) => current.runs.keepDays),
          Stream.changes,
          Stream.drop(1),
          Stream.runForEach(() => purgeLogged),
        ),
        layerScope,
      )

      return RunRetention.of({ purge: purgeLogged })
    }),
  )
}
