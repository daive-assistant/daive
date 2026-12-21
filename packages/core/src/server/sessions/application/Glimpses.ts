import { type GlimpseRow, type SessionEntry, SessionGlimpse } from "@daive/sdk/contracts"
import { Clock, Context, Effect, Fiber, Layer, PubSub, RcRef, Semaphore, Stream } from "effect"
import { Redactor } from "../../platform/index.ts"
import { foldGlimpse } from "../domain/glimpse.ts"
import { HeldSessions } from "./HeldSessions.ts"

/** How often a session's glimpse leaves at most, after its first send: twice a second. */
export const GLIMPSE_EVERY_MS = 500
/** How long the shared reader lives on once nobody watches any more. */
export const GLIMPSES_IDLE_MS = 10_000

/** What the shared reader holds of one session. */
interface Track {
  /** Its glimpse now. */
  lines: ReadonlyArray<GlimpseRow>
  /** The last entry folded: one seen again is dropped by its place. */
  lastSeq: number
  /** When its glimpse last left; `null`: never. */
  sentAt: number | null
  /** The send held back until `GLIMPSE_EVERY_MS` passed; `null`: none. */
  timer: Fiber.Fiber<void> | null
}

/** The shared reader, while someone watches: what it sent last per session, and its hub. */
interface Shared {
  readonly sent: ReadonlyMap<string, SessionGlimpse>
  readonly hub: PubSub.PubSub<SessionGlimpse>
}

/**
 * The last things each session did, for the glimpses of the web (`WatchGlimpses`). The core's
 * alone: no plugin gets it.
 *
 * - Its source is what the sessions hold in memory, then each of their events
 *   (`HeldSessions.inMemory`, `HeldSessions.events`): no read of a disk, no write. After a restart
 *   a session has no glimpse until it does something again.
 * - Nothing runs while nobody watches: one reader, shared by every watcher, opens with the first
 *   and closes `GLIMPSES_IDLE_MS` after the last.
 * - Per session, its first glimpse leaves at once, then twice a second at most, the last value
 *   winning; only the session that changed leaves, never every one again.
 * - Every text is scrubbed of the known secrets (`Redactor`), on one line, cut to its limit.
 */
export class Glimpses extends Context.Service<
  Glimpses,
  {
    /**
     * One glimpse per session that changed: first one per held session with lines, then each
     * change; a removed session's leaves once, empty.
     */
    readonly watch: Stream.Stream<SessionGlimpse>
  }
>()("@daive/core/server/sessions/Glimpses") {
  static readonly layer = Layer.effect(
    Glimpses,
    Effect.gen(function* () {
      const sessions = yield* HeldSessions
      const redactor = yield* Redactor

      /** The reader, opened in its own scope: closing it interrupts what it forked. */
      const open = Effect.gen(function* () {
        const scope = yield* Effect.scope
        const hub = yield* PubSub.unbounded<SessionGlimpse>()
        yield* Effect.addFinalizer(() => PubSub.shutdown(hub))
        const sent = new Map<string, SessionGlimpse>()
        const tracks = new Map<string, Track>()
        const lock = yield* Semaphore.make(1)

        const send = (id: string, track: Track) =>
          Effect.gen(function* () {
            track.sentAt = yield* Clock.currentTimeMillis
            const glimpse = new SessionGlimpse({ id, lines: track.lines })
            sent.set(id, glimpse)
            yield* PubSub.publish(hub, glimpse)
          })

        /** Sends the glimpse of `id` now, or once `GLIMPSE_EVERY_MS` passed since the last. */
        const schedule = (id: string, track: Track) =>
          Effect.gen(function* () {
            if (track.timer !== null) return
            const now = yield* Clock.currentTimeMillis
            const wait = track.sentAt === null ? 0 : track.sentAt + GLIMPSE_EVERY_MS - now
            if (wait <= 0) return yield* send(id, track)
            track.timer = yield* Effect.sleep(wait).pipe(
              Effect.andThen(
                lock.withPermits(1)(
                  Effect.suspend(() => {
                    track.timer = null
                    return tracks.get(id) === track ? send(id, track) : Effect.void
                  }),
                ),
              ),
              Effect.forkIn(scope),
            )
          })

        const fold = (id: string, entries: ReadonlyArray<SessionEntry>) =>
          Effect.gen(function* () {
            const scrub = yield* redactor.scrubber
            const track = tracks.get(id) ?? { lines: [], lastSeq: 0, sentAt: null, timer: null }
            tracks.set(id, track)
            const before = track.lines
            for (const entry of entries) {
              if (entry.seq <= track.lastSeq) continue
              track.lastSeq = entry.seq
              track.lines = foldGlimpse(track.lines, entry, scrub)
            }
            if (track.lines !== before) yield* schedule(id, track)
          })

        /** A session no longer held: its glimpse leaves once more, empty, and is forgotten. */
        const forget = (held: ReadonlySet<string>) =>
          Effect.gen(function* () {
            for (const [id, track] of [...tracks]) {
              if (held.has(id)) continue
              tracks.delete(id)
              if (track.timer !== null) yield* Fiber.interrupt(track.timer)
              if (sent.delete(id)) {
                yield* PubSub.publish(hub, new SessionGlimpse({ id, lines: [] }))
              }
            }
          })

        // Subscribed before the memory is read: no event is missed, one seen twice is dropped.
        const pull = yield* Stream.toPull(sessions.events)
        yield* lock.withPermits(1)(
          Effect.forEach(
            yield* sessions.inMemory,
            ({ sessionId, entries }) => fold(sessionId, entries),
            { discard: true },
          ),
        )
        yield* pull.pipe(
          Effect.flatMap((events) =>
            lock.withPermits(1)(
              Effect.forEach(events, ({ sessionId, entry }) => fold(sessionId, [entry]), {
                discard: true,
              }),
            ),
          ),
          Effect.forever,
          Effect.ignore,
          Effect.forkIn(scope),
        )
        yield* sessions.changes.pipe(
          Stream.runForEach((all) =>
            lock.withPermits(1)(forget(new Set(all.map((session) => session.id)))),
          ),
          Effect.forkIn(scope),
        )
        return { sent, hub } satisfies Shared
      })

      const reader = yield* RcRef.make({
        acquire: open,
        idleTimeToLive: GLIMPSES_IDLE_MS,
      })

      return Glimpses.of({
        watch: Stream.unwrap(
          Effect.gen(function* () {
            const { sent, hub } = yield* RcRef.get(reader)
            // Subscribed before what was sent is read: a glimpse sent in between comes twice, the
            // same, never out of order.
            const subscription = yield* PubSub.subscribe(hub)
            const now = [...sent.values()].filter((glimpse) => glimpse.lines.length > 0)
            return Stream.concat(Stream.fromIterable(now), Stream.fromSubscription(subscription))
          }),
        ),
      })
    }),
  )
}
