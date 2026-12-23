/**
 * Who drives a session's browser. While I do, the gate of Claude's gestures is held: each of its
 * calls waits for me. With no panel open on the session for a while, the hand goes back by itself,
 * so that a tab I closed never leaves Claude waiting.
 */

import { Effect, Fiber, type Scope, Semaphore } from "effect"

export const ALONE_AFTER = "30 seconds"

export interface Hand {
  /** What Claude's gestures take, one at a time. */
  readonly gate: Semaphore.Semaphore
  readonly mine: () => boolean
  /** Mine once the gesture in flight is done. */
  readonly take: Effect.Effect<void>
  readonly give: Effect.Effect<void>
  /** A panel shows the session until the scope closes. */
  readonly watched: Effect.Effect<void, never, Scope.Scope>
  /** I acted on the page. */
  readonly act: () => void
  /** Whether I did since this was last asked: Claude is told once. */
  readonly acted: () => boolean
}

/** `changed` runs each time the hand moves; `scope` holds the wait before it goes back alone. */
export const makeHand = (changed: Effect.Effect<void>, scope: Scope.Scope): Hand => {
  const gate = Semaphore.makeUnsafe(1)
  /** One take at a time: two would leave the second waiting for the gate. */
  const taking = Semaphore.makeUnsafe(1)
  let mine = false
  let panels = 0
  let acted = false
  let alone: Fiber.Fiber<void> | null = null

  // Waits for nothing: a gesture that finds its browser gone gives the hand from inside the gate,
  // while a take may be waiting for that very gate.
  const give: Effect.Effect<void> = Effect.suspend(() => {
    if (!mine) return Effect.void
    mine = false
    return Effect.andThen(gate.release(1), changed)
  })

  const stay = Effect.suspend(() => {
    const waiting = alone
    alone = null
    return waiting === null ? Effect.void : Fiber.interrupt(waiting)
  })

  const leave = Effect.suspend(() => {
    if (!mine || panels > 0) return Effect.void
    return Effect.sleep(ALONE_AFTER).pipe(
      // It is past waiting: nothing interrupts the hand going back.
      Effect.andThen(
        Effect.suspend(() => {
          alone = null
          return panels > 0 ? Effect.void : give
        }),
      ),
      Effect.forkIn(scope),
      Effect.flatMap((fiber) =>
        Effect.sync(() => {
          alone = fiber
        }),
      ),
    )
  })

  return {
    gate,
    mine: () => mine,
    take: taking
      .withPermits(1)(
        Effect.suspend(() => {
          if (mine) return Effect.void
          return Effect.uninterruptibleMask((restore) =>
            restore(gate.take(1)).pipe(
              Effect.andThen(
                Effect.suspend(() => {
                  mine = true
                  return changed
                }),
              ),
            ),
          )
        }),
      )
      .pipe(Effect.andThen(stay), Effect.andThen(leave)),
    give,
    watched: Effect.acquireRelease(
      Effect.suspend(() => {
        panels++
        return stay
      }),
      () =>
        Effect.suspend(() => {
          panels--
          return leave
        }),
    ),
    act: () => {
      acted = true
    },
    acted: () => {
      const was = acted
      acted = false
      return was
    },
  }
}
