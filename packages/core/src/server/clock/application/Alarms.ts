import {
  type Alarm,
  alarmOwnerOf,
  type ClockView,
  CORE_EVENTS_OWNER,
  LOOK_EVERY,
  look as lookAt,
  type Ring,
  type Span,
} from "@daive/sdk/contracts"
import {
  Cause,
  Clock,
  Context,
  Deferred,
  Effect,
  Exit,
  Layer,
  Option,
  Queue,
  type Scope,
  Semaphore,
  type Stream,
  SubscriptionRef,
} from "effect"
import { Events } from "../../events/index.ts"
import { Home } from "../../platform/index.ts"
import { CLOCK_FILE_NAME, CLOCK_FILE_SPEC, lastRecordOf } from "../domain/clockFile.ts"
import { presenceAfterLook, presenceWithin } from "../domain/presence.ts"
import { LocalZone } from "../ports/LocalZone.ts"

/** How long a ring's owner is waited for: it writes and returns, what is slow starts later. */
export const RING_WAIT = "5 seconds"
/** How many owners are rung at once. */
const RINGS_AT_ONCE = 8
/** How often, at most, the current span of presence is written as it grows. */
const PRESENCE_WRITE_MS = 5 * 60_000

/** What rings the alarms of an owner: a short, lasting write. */
type RingHandler = (ring: Ring) => Effect.Effect<void>

/**
 * The one clock of the core: every alarm of Daive, kept by its owner ("rule", "session",
 * "message"), which sets it again when the server starts. One fiber looks at the clock (`look`, in
 * the machine's zone read again each time) at most every 30 s, rings what is due to its owner, at
 * most 8 at once, each waited for 5 s at most, then keeps the last due time each alarm rang for in
 * `clock.json`. A ring that fails or takes longer keeps its `last`: it rings again at the next look,
 * its owner's write stopping a double effect. A look long after the one before records
 * `core.clock.slept`. Nothing rings before `start`, which `app/` calls once every owner set its
 * alarms again. Each look also keeps when Daive ran (`presence`, in `clock.json`): a look less
 * than 90 s after the one before extends the current span, any other opens a new one; a span that
 * begins is written at once, one that grows every 5 minutes at most, beside the looks.
 */
export class Alarms extends Context.Service<
  Alarms,
  {
    /** Sets or replaces it (its `last` stays); looks at once. */
    readonly set: (alarm: Alarm) => Effect.Effect<void>
    /** Forgets it and its `last`. Nothing when there is none. */
    readonly cancel: (id: string) => Effect.Effect<void>
    /** One per owner ("rule", "session", "message"). `ring` writes and returns: waited for 5 s at most. */
    readonly handle: (owner: string, ring: RingHandler) => Effect.Effect<void, never, Scope.Scope>
    /** Waits until `at`, by looks: past already, it returns at once. Interruptible, kept nowhere. */
    readonly sleepUntil: (at: number) => Effect.Effect<{ readonly lateMs: number }>
    /** Opens the gate once every owner has set its alarms again (called once, by `app/`). */
    readonly start: Effect.Effect<void>
    /** Looks now (a sandbox whose clock jumped). */
    readonly look: Effect.Effect<void>
    /** When Daive ran over the last `days` days, the oldest first. */
    readonly presence: (days: number) => Effect.Effect<ReadonlyArray<Span>>
    /** What the clock tells: at once, then each time a span of presence begins. */
    readonly view: Stream.Stream<ClockView>
  }
>()("@daive/core/server/clock/Alarms") {
  /** The clock of the home. Needs `Home`, `Events` and `LocalZone`. */
  static readonly layer: Layer.Layer<Alarms, never, Home | Events | LocalZone> = Layer.effect(
    Alarms,
    Effect.gen(function* () {
      const events = yield* Events
      const zones = yield* LocalZone
      const file = yield* Effect.orDie((yield* Home).file(CLOCK_FILE_NAME, CLOCK_FILE_SPEC))
      const startedAt = yield* Clock.currentTimeMillis

      const alarms = new Map<string, Alarm>()
      const handlers = new Map<string, RingHandler>()
      const stored = yield* file.read
      let last: Map<string, number> = new Map(Object.entries(stored.last))
      let presence: ReadonlyArray<Span> = stored.presence
      const view = yield* SubscriptionRef.make<ClockView>({ presenceChangedAt: null })
      let before: number | null = null
      /** The alarms whose failure was logged: once each, until one of their rings goes through. */
      const failing = new Set<string>()
      /** What waits in `sleepUntil`: told at each look. */
      const sleepers = new Set<Deferred.Deferred<void>>()
      const started = yield* Deferred.make<void>()
      const changed = yield* Queue.sliding<void>(1)
      const looking = yield* Semaphore.make(1)

      const saving = yield* Semaphore.make(1)
      /** Writes what is held now, one write at a time: the last one holds the newest. */
      const save = saving.withPermits(1)(
        Effect.suspend(() => file.write({ version: 2, last: lastRecordOf(last), presence })),
      )
      /** Presence to write: told by a look, written beside it so that no look waits on the disk. */
      const presenceMoved = yield* Queue.sliding<void>(1)
      let presenceWrittenAt = Number.NEGATIVE_INFINITY
      yield* Effect.forever(Queue.take(presenceMoved).pipe(Effect.andThen(save))).pipe(
        Effect.forkScoped,
      )
      // Stopped, the clock keeps how far the current span went.
      yield* Effect.addFinalizer(() => (before === null ? Effect.void : Effect.ignore(save)))

      const logOnce = (id: string, message: string, cause?: unknown) =>
        failing.has(id)
          ? Effect.void
          : Effect.sync(() => failing.add(id)).pipe(
              Effect.andThen(Effect.logWarning(message, { alarm: id, cause })),
            )

      /** Rings `ring` to its owner: whether it was written in time. */
      const ringOne = (ring: Ring): Effect.Effect<boolean> =>
        Effect.gen(function* () {
          const handler = handlers.get(alarmOwnerOf(ring.alarm))
          if (handler === undefined) {
            yield* logOnce(ring.alarm, "No one rings this alarm")
            return false
          }
          const exit = yield* handler(ring).pipe(Effect.exit, Effect.timeoutOption(RING_WAIT))
          if (Option.isNone(exit)) {
            yield* logOnce(ring.alarm, "An alarm's owner took too long: it rings again")
            return false
          }
          if (Exit.isFailure(exit.value)) {
            yield* logOnce(ring.alarm, "An alarm's owner failed: it rings again", exit.value.cause)
            return false
          }
          failing.delete(ring.alarm)
          return true
        })

      /** One look: rings what is due, keeps what rang, tells the sleepers. When to look again. */
      const tick = Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const zone = yield* zones.now
        const seen = new Map(alarms)
        const looked = lookAt([...seen.values()], last, { now, zone, startedAt, before })
        const measured = presenceAfterLook(presence, { now, before })
        presence = measured.spans
        if (measured.opened) yield* SubscriptionRef.set(view, { presenceChangedAt: now })
        // A span that begins is written at once, one that grows from time to time.
        if (measured.opened || now - presenceWrittenAt >= PRESENCE_WRITE_MS) {
          presenceWrittenAt = now
          yield* Queue.offer(presenceMoved, undefined)
        }
        before = now
        if (looked.slept !== null) {
          yield* events
            .dispatch({
              name: `${CORE_EVENTS_OWNER}.clock.slept`,
              data: { from: looked.slept.from, to: looked.slept.to },
              source: { owner: CORE_EVENTS_OWNER },
              trust: "own",
            })
            .pipe(
              Effect.catch((refused) =>
                Effect.logError("The core's event clock.slept was refused", refused),
              ),
            )
        }
        const rang = yield* Effect.forEach(looked.rings, ringOne, { concurrency: RINGS_AT_ONCE })
        const failed = new Set(looked.rings.filter((_, i) => rang[i] !== true).map((r) => r.alarm))
        // What changed, but for a ring that failed and an alarm cancelled meanwhile.
        const next = new Map(last)
        let moved = false
        for (const [id, at] of looked.last) {
          if (failed.has(id) || !alarms.has(id) || last.get(id) === at) continue
          next.set(id, at)
          moved = true
        }
        for (const id of looked.done) {
          if (!failed.has(id) && alarms.get(id) === seen.get(id)) alarms.delete(id)
        }
        if (moved) {
          last = next
          yield* save
        }
        // Those of now: one that is not due sleeps again at once, for the next look to tell.
        for (const sleeper of [...sleepers]) yield* Deferred.succeed(sleeper, undefined)
        return looked.nextLook
      })

      const guardedTick = looking
        .withPermits(1)(tick)
        .pipe(
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.failCause(cause)
              : Effect.logError("The clock could not look", cause).pipe(
                  Effect.andThen(Clock.currentTimeMillis),
                  Effect.map((now) => now + LOOK_EVERY),
                ),
          ),
        )

      yield* Effect.gen(function* () {
        yield* Deferred.await(started)
        for (;;) {
          const nextLook = yield* guardedTick
          const now = yield* Clock.currentTimeMillis
          const wait = Math.min(Math.max(nextLook - now, 0), LOOK_EVERY)
          yield* Effect.raceFirst(Effect.sleep(wait), Queue.take(changed))
        }
      }).pipe(Effect.forkScoped)

      const set = Effect.fn("clock.Alarms.set")(function* (alarm: Alarm) {
        alarms.set(alarm.id, alarm)
        yield* Queue.offer(changed, undefined)
      })

      const cancel = Effect.fn("clock.Alarms.cancel")(function* (id: string) {
        const had = last.has(id)
        alarms.delete(id)
        failing.delete(id)
        if (had) {
          last = new Map(last)
          last.delete(id)
          yield* save
        }
      })

      const handle = Effect.fn("clock.Alarms.handle")(function* (owner: string, ring: RingHandler) {
        handlers.set(owner, ring)
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            if (handlers.get(owner) === ring) handlers.delete(owner)
          }),
        )
      })

      const sleepUntil = Effect.fn("clock.Alarms.sleepUntil")(function* (at: number) {
        for (;;) {
          const now = yield* Clock.currentTimeMillis
          if (now >= at) return { lateMs: now - at }
          const looked = yield* Deferred.make<void>()
          sleepers.add(looked)
          yield* Deferred.await(looked).pipe(
            Effect.timeoutOption(at - now),
            Effect.ensuring(Effect.sync(() => sleepers.delete(looked))),
          )
        }
      })

      const start = Effect.gen(function* () {
        if (yield* Deferred.isDone(started)) return
        // An alarm no owner set again is gone, and so is its `last`.
        const kept = new Map([...last].filter(([id]) => alarms.has(id)))
        if (kept.size !== last.size) {
          last = kept
          yield* save
        }
        yield* Deferred.succeed(started, undefined)
      }).pipe(Effect.withSpan("clock.Alarms.start"))

      const look = Effect.gen(function* () {
        if (!(yield* Deferred.isDone(started))) return
        yield* guardedTick
        yield* Queue.offer(changed, undefined)
      }).pipe(Effect.withSpan("clock.Alarms.look"))

      const presenceOf = Effect.fn("clock.Alarms.presence")(function* (days: number) {
        return presenceWithin(presence, days, yield* Clock.currentTimeMillis)
      })

      return Alarms.of({
        set,
        cancel,
        handle,
        sleepUntil,
        start,
        look,
        presence: presenceOf,
        view: SubscriptionRef.changes(view),
      })
    }),
  )
}
