import { type CatalogSnapshot, subjectKey } from "@daive/sdk/contracts"
import { Catalog, Rules, Workspaces } from "@daive/sdk/server"
import { Clock, Context, Effect, Layer, Option, Semaphore, Stream, SubscriptionRef } from "effect"
import { actionInfoOf, runsAnywhere } from "../../shared/actions.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { entriesOf, movedFrom } from "../domain/entries.ts"
import { rulesOf, sameRules } from "../domain/rules.ts"
import { Machine } from "./Machine.ts"
import { ScheduleStore } from "./ScheduleStore.ts"

/**
 * Keeps each schedule turned on here as a rule of the core's automations, which the core's clock
 * rings: the plugin has no clock, no timer, no queue of its own. `sync` reads the files, this
 * machine and the workspaces as they are now, moves `from` to now for each schedule whose moment
 * changed, then gives the core the rules they make (`Rules.replace`) when they are not those it
 * keeps already. Every change of the RPCs runs `exclusive`ly with it, so a sync never writes over
 * a change it did not see.
 */
export class ScheduleRules extends Context.Service<
  ScheduleRules,
  {
    readonly sync: Effect.Effect<void>
    /** `effect`, then a sync, alone: no other sync or change runs meanwhile. */
    readonly exclusive: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
    /** Every schedule as it is now: its file and what this machine knows of it. */
    readonly entries: Effect.Effect<ReadonlyArray<ScheduleEntry>>
    /** The catalog as it was last told, `null` before it was. */
    readonly catalog: Effect.Effect<CatalogSnapshot | null>
    /** The catalog, on every change. */
    readonly catalogChanges: Stream.Stream<CatalogSnapshot | null>
  }
>()("@daive/plugin-schedules/ScheduleRules") {
  static readonly layer = Layer.effect(
    ScheduleRules,
    Effect.gen(function* () {
      const store = yield* ScheduleStore
      const machine = yield* Machine
      const rules = yield* Rules
      const workspaces = yield* Workspaces
      const catalog = yield* Catalog
      const lock = yield* Semaphore.make(1)

      // The catalog as it is told: which kinds run as dry runs, which actions are known. Its first
      // value is waited for, so that the first sync, before the layer is there, does not create a
      // rule whose kind declares `dryRuns` as asking first: a rule's start is read only when it is
      // born.
      const first = yield* Stream.runHead(catalog.changes)
      const snapshot = yield* SubscriptionRef.make<CatalogSnapshot | null>(Option.getOrNull(first))
      yield* catalog.changes.pipe(
        Stream.runForEach((one) => SubscriptionRef.set(snapshot, one)),
        Effect.forkScoped,
      )

      const entries = Effect.gen(function* () {
        return entriesOf(yield* store.current, yield* machine.current, store.folder)
      })

      const syncOnce = Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const files = yield* store.current
        const known = yield* machine.update((held) => movedFrom(held, files, now))
        const catalogNow = yield* SubscriptionRef.get(snapshot)
        const kinds = catalogNow?.actionKinds ?? []
        const saved = yield* rules.list
        const specs = rulesOf(entriesOf(files, known, store.folder), saved, {
          workspaces: yield* workspaces.list,
          anywhereOf: (action) => actionInfoOf(catalogNow, action)?.anywhere ?? null,
          dryRunsOf: (kind) => kinds.some((one) => one.kind === kind && one.dryRuns === true),
        })
        if (sameRules(specs, saved)) return
        yield* rules.replace(specs).pipe(
          Effect.asVoid,
          Effect.catch((refused) =>
            Effect.logWarning("The schedules' rules were refused", refused.message),
          ),
        )
      })

      const sync = Effect.fn("schedules.ScheduleRules.sync")(function* () {
        yield* lock.withPermits(1)(syncOnce)
      })

      const exclusive = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        lock.withPermits(1)(Effect.tap(effect, () => syncOnce))

      return ScheduleRules.of({
        sync: sync(),
        exclusive,
        entries,
        catalog: SubscriptionRef.get(snapshot),
        catalogChanges: SubscriptionRef.changes(snapshot),
      })
    }),
  )

  /**
   * Syncs once the files, this machine and the workspaces are read, before the layer is there: the
   * core's clock starts once the plugins are, and must find the rules as the files say them. Then
   * again on every change of any of them, or of which actions need no workspace, in one fiber, each sync reading what is there then.
   */
  static readonly follow = Layer.effectDiscard(
    Effect.gen(function* () {
      const scheduleRules = yield* ScheduleRules
      const store = yield* ScheduleStore
      const machine = yield* Machine
      const workspaces = yield* Workspaces
      yield* scheduleRules.sync
      const changed = <A>(stream: Stream.Stream<A>) => Stream.map(stream, () => undefined)
      // Of the catalog, only which actions need no workspace: it changes often, for other reasons.
      const anywhere = scheduleRules.catalogChanges.pipe(
        Stream.map((catalog) =>
          (catalog?.launchables ?? [])
            .filter(runsAnywhere)
            .map((one) => subjectKey(one.subject))
            .join("\n"),
        ),
        Stream.changes,
      )
      yield* Stream.mergeAll(
        [
          changed(store.entries),
          changed(machine.changes),
          changed(workspaces.changes),
          changed(anywhere),
        ],
        { concurrency: "unbounded" },
      ).pipe(
        Stream.runForEach(() => scheduleRules.sync),
        Effect.forkScoped,
      )
    }),
  )
}
