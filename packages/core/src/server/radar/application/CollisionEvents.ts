import { CORE_EVENTS_OWNER, type Collision } from "@daive/sdk/contracts"
import { Effect, Layer, Option, Ref, Stream } from "effect"
import { Events } from "../../events/index.ts"
import { HeldSessions } from "../../sessions/index.ts"
import { collisionEventsOf, occurrenceOf } from "../domain/collisionEvents.ts"
import { Radar } from "./Radar.ts"

/**
 * The radar's collisions as the core's events (`core.workspace.collisionStarted`, `…Cleared`): one
 * per collision, from the changes of what the radar shows, never one per side, so that a rule on
 * them starts once. Each is keyed by the collision and its `since`, so that a collision shown again
 * after a restart is not told twice. What Claude read from outside marks the event: a session of
 * either side that did makes it `outside`, and its end keeps the mark of its start.
 */
export const CollisionEvents = Layer.effectDiscard(
  Effect.gen(function* () {
    const radar = yield* Radar
    const sessions = yield* HeldSessions
    const events = yield* Events
    const shown = yield* Ref.make<ReadonlyArray<Collision> | null>(null)
    // The trust each collision started with, until it ends.
    const trusts = yield* Ref.make<ReadonlyMap<string, "own" | "outside">>(new Map())

    /**
     * Whether a session of either side read content from outside: a side is a folder, and any of
     * its sessions may have written the lines.
     */
    const readOutside = (collision: Collision) =>
      Effect.gen(function* () {
        for (const side of [collision.a, collision.b]) {
          for (const id of side.sessions) {
            const held = Option.getOrNull(yield* Effect.option(sessions.get(id)))
            if (held?.readOutside === true) return true
          }
        }
        return false
      })

    yield* Stream.runForEach(radar.changes, (state) =>
      Effect.gen(function* () {
        const before = yield* Ref.getAndSet(shown, state.collisions)
        for (const event of collisionEventsOf(before, state)) {
          const occurrence = occurrenceOf(event.collision)
          const kept = (yield* Ref.get(trusts)).get(occurrence)
          const trust =
            kept ??
            ((yield* readOutside(event.collision)) ? ("outside" as const) : ("own" as const))
          yield* Ref.update(trusts, (all) => {
            const next = new Map(all)
            if (event.name.endsWith("Started")) next.set(occurrence, trust)
            else next.delete(occurrence)
            return next
          })
          const lead = event.collision.a.sessions[0]
          yield* events
            .dispatch({
              name: event.name,
              key: event.key,
              data: event.data,
              source: {
                owner: CORE_EVENTS_OWNER,
                ref: event.collision.id,
                ...(lead === undefined ? {} : { href: `/sessions/${lead}/changes` }),
              },
              trust,
            })
            .pipe(
              // References and counts only: a refusal is a bug of the core's kinds, said loud.
              Effect.catch((refused) =>
                Effect.logError(
                  `The core's event ${event.name} of a collision was refused`,
                  refused,
                ),
              ),
            )
        }
      }),
    ).pipe(Effect.forkScoped)
  }),
)
