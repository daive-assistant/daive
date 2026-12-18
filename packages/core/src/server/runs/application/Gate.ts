import {
  admit,
  type GateState,
  type MoveTo,
  placeOfNew,
  QUOTA_FRESH_MS,
  QueueMessages,
  type QueueView,
  quotaLimitsOf,
  Refused,
  type RunStart,
  ranksFor,
  reachedOf,
} from "@daive/sdk/contracts"
import {
  Clock,
  Context,
  Effect,
  Layer,
  Option,
  Queue,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { Catalog } from "../../catalog/index.ts"
import { PluginGate } from "../../platform/index.ts"
import { Preferences } from "../../settings/index.ts"
import { folderLabelOf, gateStateOf, queuedRootsOf, typicalMsOf } from "../domain/gate.ts"
import { startedAlone } from "../domain/grants.ts"
import { withHold } from "../domain/runRecord.ts"
import { ClaudeLimit } from "../ports/ClaudeLimit.ts"
import { LinkedSessions } from "../ports/LinkedSessions.ts"
import { Launcher } from "./Launcher.ts"
import { RunStore } from "./RunStore.ts"

/** The gate looks again at least this often: an hour passed (`notBefore`), a loop stood still. */
export const GATE_EVERY = "30 seconds"

/** After a start, how long the gate waits at most for the kinds of the queued runs to be there. */
export const READY_WITHIN_MS = 60_000

/**
 * The one gate between a run that is wanted (`queued`) and a run that starts: a fiber that wakes
 * when the runs, my preferences, the registered kinds or what is known of Claude's limit
 * (`ClaudeLimit`: a run whose kind opens a session waits while it is reached, or, when it starts
 * alone, while the window passes the share I left to my work) change, and every
 * `GATE_EVERY`; it calls the pure `admit` on what the runs are now (`GateState`, those it elected
 * `preparing`) and starts the one it names through `Launcher.startAdmitted`, again until none can
 * start. Two wakes make one.
 * The gate depends on the launcher, never the reverse. What I do to the queue (move, start, approve)
 * goes through the same lock.
 */
export class Gate extends Context.Service<
  Gate,
  {
    /** Facts, never reasons: the page, the pill and the server call `admit` on the same state. */
    readonly view: Stream.Stream<QueueView>
    /** Moves the queued roots `ids`, in the order they had; refused when `to` names a run gone. */
    readonly move: (ids: ReadonlyArray<string>, to: MoveTo) => Effect.Effect<void, Refused>
    /**
     * In its turn (and Retry: its "not before" and the times its target did not answer cleared),
     * not before an hour, or now: past everything but a folder or a target another family holds,
     * unless `over` says I was told.
     */
    readonly setStart: (id: string, start: RunStart) => Effect.Effect<void, Refused>
    /**
     * My go-ahead to queued runs that wait for it, each on the plan I saw (`seen`): it gets its
     * turn after my last, mine behind it. The ids whose plan changed meanwhile come back.
     */
    readonly approve: (
      runs: ReadonlyArray<{ readonly id: string; readonly seen: string }>,
    ) => Effect.Effect<ReadonlyArray<string>, Refused>
  }
>()("@daive/core/server/runs/Gate") {
  static readonly layer = Layer.effect(
    Gate,
    Effect.gen(function* () {
      const store = yield* RunStore
      const launcher = yield* Launcher
      const catalog = yield* Catalog
      const preferences = yield* Preferences
      const plugins = yield* PluginGate
      const limit = yield* ClaudeLimit
      const sessions = yield* LinkedSessions
      const layerScope = yield* Effect.scope
      const openedAt = yield* Clock.currentTimeMillis

      /** Elected, their start under way: `preparing` for the gate. In memory: a restart drops it. */
      const leaving = new Set<string>()
      const lock = yield* Semaphore.make(1)
      const serial = lock.withPermits(1)
      const wakes = yield* Queue.sliding<void>(1)
      const wake = Effect.asVoid(Queue.offer(wakes, undefined))

      const kindsNow = Effect.map(Stream.runHead(catalog.snapshot), (snapshot) =>
        Option.isNone(snapshot) ? [] : snapshot.value.actionKinds.map((one) => one.kind),
      )

      /** The plugins being swapped now: their runs wait in the queue, said (`Reloading`). */
      const closedNow = Effect.map(Stream.runHead(plugins.closed), (closed) =>
        Option.getOrElse(closed, (): ReadonlySet<string> => new Set()),
      )

      /**
       * What the quota says now: until when Claude's limit is reached (the sessions whose turn
       * waits for it, and the windows full in a fresh reading), and whether what starts alone leaves
       * the room to my work. What was never read, or not lately, holds nothing.
       */
      const quotaNow = (yieldAt: number) =>
        Effect.gen(function* () {
          const reading = Option.getOrNull(yield* Stream.runHead(limit.reading))
          const now = yield* Clock.currentTimeMillis
          return quotaLimitsOf(reading, reachedOf(yield* sessions.list, now), yieldAt, now)
        })

      /**
       * Before the lock, and only for what starts alone and opens Claude (nobody watches the quota at
       * night): reads it again when what is known is older than `QUOTA_FRESH_MS`. A read that fails
       * lets everything start.
       */
      const readQuotaForAlone = Effect.gen(function* () {
        const runs = yield* SubscriptionRef.get(store.runs)
        const wanted = [...runs.values()].some(
          (run) =>
            run.status === "queued" &&
            run.claims.claude &&
            run.parent === null &&
            startedAlone(run),
        )
        if (wanted) yield* limit.readIfOlderThan(QUOTA_FRESH_MS)
      })

      /** Wakes when a session starts or stops waiting for Claude's limit to reset. */
      const reachedChanges = sessions.changes.pipe(
        Stream.map((all) => reachedOf(all, 0)),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      )

      /** Wakes when the hold of what starts alone (`automations.pausedUntil`) expires by itself. */
      const holdEnds = preferences.changes.pipe(
        Stream.map((prefs) => prefs.automations.pausedUntil),
        Stream.changes,
        Stream.switchMap((until) =>
          until === null
            ? Stream.empty
            : Stream.fromEffect(
                Effect.flatMap(Clock.currentTimeMillis, (now) =>
                  Effect.sleep(Math.max(0, until - now + 1)),
                ),
              ),
        ),
      )

      const stateNow: Effect.Effect<GateState> = Effect.gen(function* () {
        const runs = yield* SubscriptionRef.get(store.runs)
        const prefs = yield* preferences.get
        const state = gateStateOf(
          runs,
          leaving,
          yield* kindsNow,
          prefs,
          yield* Clock.currentTimeMillis,
          yield* quotaNow(prefs.automations.quotaYieldAt),
        )
        const closed = yield* closedNow
        if (closed.size === 0) return state
        const reloading: Record<string, string> = {}
        for (const run of state.runs) {
          const owner = plugins.ownerOfKind(run.kind)
          if (closed.has(owner)) reloading[run.kind] = owner
        }
        return { ...state, reloading }
      })

      const refused = (key: "notQueued" | "moveChanged" | "approveFirst" | "kindMissing") =>
        new Refused({ message: QueueMessages.text(key) })

      /** Starts `id` through the launcher, counted in `leaving` until it is done; then looks again. */
      const startOne = (id: string) =>
        launcher.startAdmitted(id).pipe(
          Effect.ensuring(
            Effect.andThen(
              Effect.sync(() => leaving.delete(id)),
              wake,
            ),
          ),
        )

      /** Admits and starts, one at a time, until `admit` names none. */
      const admitAll = Effect.andThen(
        readQuotaForAlone,
        serial(
          Effect.gen(function* () {
            for (;;) {
              const now = yield* Clock.currentTimeMillis
              const { start } = admit(yield* stateNow, now)
              if (start === null) return
              leaving.add(start)
              yield* Effect.forkIn(startOne(start), layerScope)
            }
          }),
        ),
      ).pipe(
        Effect.withSpan("runs.Gate.admit"),
        Effect.catchCause((cause) => Effect.logError("The queue's gate failed to admit", cause)),
      )

      // What wakes the gate: the runs, my preferences, the kinds, a swap, Claude's limit, the time.
      for (const changes of [
        SubscriptionRef.changes(store.runs),
        preferences.changes,
        catalog.snapshot,
        plugins.closed,
        limit.reading,
        reachedChanges,
        holdEnds,
        Stream.tick(GATE_EVERY),
      ] as ReadonlyArray<Stream.Stream<unknown>>) {
        yield* Effect.forkIn(
          Stream.runForEach(changes, () => wake),
          layerScope,
        )
      }
      yield* Effect.forkIn(Effect.forever(Effect.andThen(Queue.take(wakes), admitAll)), layerScope)

      const viewNow = Effect.gen(function* () {
        const runs = yield* SubscriptionRef.get(store.runs)
        const state = yield* stateNow
        const now = yield* Clock.currentTimeMillis
        const queued = state.runs.filter((run) => run.status === "queued")
        return {
          state,
          typicalMs: typicalMsOf(runs.values()),
          ready:
            now - openedAt >= READY_WITHIN_MS ||
            queued.every((run) => state.kinds.includes(run.kind)),
        } satisfies QueueView
      })

      const view: Stream.Stream<QueueView> = Stream.mergeAll(
        [
          SubscriptionRef.changes(store.runs),
          preferences.changes,
          catalog.snapshot,
          plugins.closed,
          limit.reading,
          reachedChanges,
          holdEnds,
          // Claude's limit reset: what it held shows no reason of it any more.
          Stream.tick(GATE_EVERY),
          // Ready at the latest once the kinds had their time.
          Stream.fromEffect(
            Effect.flatMap(Clock.currentTimeMillis, (now) =>
              Effect.sleep(Math.max(0, openedAt + READY_WITHIN_MS - now)),
            ),
          ),
        ] as ReadonlyArray<Stream.Stream<unknown>>,
        { concurrency: "unbounded" },
      ).pipe(
        Stream.mapEffect(() => viewNow),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      )

      /** The rank of `id` written where `to` puts it among the queued roots. */
      const rankTo = (id: string, to: (queue: GateState["runs"]) => MoveTo) =>
        Effect.gen(function* () {
          const queue = queuedRootsOf((yield* stateNow).runs)
          const ranks = ranksFor(queue, [id], to(queue.filter((run) => run.id !== id)))
          if (ranks === null) return false
          yield* writeRanks(ranks)
          return true
        })

      const writeRanks = (ranks: ReadonlyMap<string, number>) =>
        Effect.forEach(
          ranks,
          ([id, rank]) =>
            Effect.ignore(
              store.update(id, (current, now) =>
                current.status === "queued" && current.hold !== null
                  ? withHold(current, { ...current.hold, rank }, now)
                  : current,
              ),
            ),
          { discard: true },
        )

      const move = Effect.fn("runs.Gate.move")(function* (
        ids: ReadonlyArray<string>,
        to: MoveTo,
      ): Effect.fn.Return<void, Refused> {
        yield* serial(
          Effect.gen(function* () {
            const queue = queuedRootsOf((yield* stateNow).runs)
            if (!ids.some((id) => queue.some((run) => run.id === id))) {
              return yield* refused("notQueued")
            }
            const ranks = ranksFor(queue, ids, to)
            if (ranks === null) return yield* refused("moveChanged")
            yield* writeRanks(ranks)
          }),
        )
        yield* wake
      })

      const setStart = Effect.fn("runs.Gate.setStart")(function* (
        id: string,
        start: RunStart,
      ): Effect.fn.Return<void, Refused> {
        const now = yield* Clock.currentTimeMillis
        const run = yield* store.get(id)
        if (run.status !== "queued") return yield* refused("notQueued")
        const hold = run.hold
        switch (start._tag) {
          case "InTurn":
          case "NotBefore": {
            yield* Effect.ignore(
              store.update(id, (current, at) =>
                current.status !== "queued" || current.hold === null
                  ? current
                  : withHold(
                      current,
                      start._tag === "InTurn"
                        ? {
                            ...current.hold,
                            notBefore: null,
                            tries: 0,
                            note: current.hold.approval ? current.hold.note : null,
                          }
                        : { ...current.hold, notBefore: start.at },
                      at,
                    ),
              ),
            )
            return yield* wake
          }
          case "Now": {
            if (hold?.approval === true) return yield* refused("approveFirst")
            const elected = yield* serial(
              Effect.gen(function* () {
                // Started twice: the second finds nothing to do.
                if (leaving.has(id)) return false
                const state = yield* stateNow
                if (!state.kinds.includes(run.subject.kind)) return yield* refused("kindMissing")
                const reasons = admit(state, now).held.get(id) ?? []
                const risk = reasons.find(
                  (reason) => reason._tag === "Folder" || reason._tag === "Target",
                )
                if (risk !== undefined && !start.over) {
                  const holder = (yield* SubscriptionRef.get(store.runs)).get(risk.run)
                  const action = holder?.label ?? run.label
                  return yield* new Refused({
                    message:
                      risk._tag === "Folder"
                        ? QueueMessages.text("folderRisk", {
                            action,
                            folder: folderLabelOf(risk.folder),
                          })
                        : QueueMessages.text("targetRisk", { action }),
                  })
                }
                leaving.add(id)
                return true
              }),
            )
            if (elected) yield* startOne(id)
          }
        }
      })

      const approve = Effect.fn("runs.Gate.approve")(function* (
        runs: ReadonlyArray<{ readonly id: string; readonly seen: string }>,
      ): Effect.fn.Return<ReadonlyArray<string>, Refused> {
        const changed: Array<string> = []
        yield* serial(
          Effect.forEach(
            runs,
            ({ id, seen }) =>
              Effect.gen(function* () {
                const now = yield* Clock.currentTimeMillis
                let approved = false
                yield* store
                  .update(id, (current, at) => {
                    if (
                      current.status !== "queued" ||
                      current.hold?.approval !== true ||
                      current.request.seen !== seen
                    ) {
                      return current
                    }
                    approved = true
                    // Mine now (S1, rule 5): I am behind it, it is my gesture.
                    return withHold(
                      {
                        ...current,
                        grant: { ...current.grant, behind: "me", maxMode: "auto", gesture: true },
                        launchedBy:
                          current.launchedBy._tag === "Rule"
                            ? { ...current.launchedBy, released: true }
                            : current.launchedBy,
                      },
                      { ...current.hold, approval: false, changes: [], note: null, since: now },
                      at,
                    )
                  })
                  .pipe(Effect.option)
                if (!approved) {
                  changed.push(id)
                  return
                }
                // Its turn: after my last.
                yield* rankTo(id, (queue) => placeOfNew(queue, false))
              }),
            { discard: true },
          ),
        )
        yield* wake
        return changed
      })

      return Gate.of({ view, move, setStart, approve })
    }),
  )
}
