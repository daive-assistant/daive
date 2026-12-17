import { isEnded, Refused, type Run, RunMessages } from "@daive/sdk/contracts"
import type { Sessions } from "@daive/sdk/server"
import { Effect, Fiber, SubscriptionRef } from "effect"
import { moved } from "../domain/runRecord.ts"
import type { RunStore } from "./RunStore.ts"

/**
 * Stop, without its kind's cancel path (the `Launcher` decides): `halt` stops the run's live
 * children first, each the same way, then interrupts its body, and its linked sessions' turns stop
 * (the sessions stay); `stop` then ends it `cancelled`. A run that ended is refused.
 */
export const stopRunWith = (store: RunStore["Service"], sessions: Sessions["Service"]) => {
  const halt = (run: Run): Effect.Effect<void> =>
    Effect.gen(function* () {
      const children = [...(yield* SubscriptionRef.get(store.runs)).values()].filter(
        (it) => it.parent === run.id && !isEnded(it.status),
      )
      yield* Effect.forEach(children, (child) => Effect.ignore(stop(child.id)), { discard: true })
      const fiber = yield* store.fiberOf(run.id)
      if (fiber !== undefined) yield* Fiber.interrupt(fiber)
      yield* store.untrack(run.id)
      // A linked session's turn stops too; the session stays.
      const now = yield* Effect.orDie(store.get(run.id))
      yield* Effect.forEach(now.sessions, (session) => Effect.ignore(sessions.interrupt(session)), {
        discard: true,
      })
    })

  const stop = (id: string): Effect.Effect<void, Refused> =>
    Effect.gen(function* () {
      const run = yield* store.get(id)
      if (isEnded(run.status)) {
        return yield* new Refused({ message: RunMessages.text("ended") })
      }
      yield* halt(run)
      yield* store.update(id, (current, now) =>
        moved(current, "cancelled", now, {
          waits: [],
          error: RunMessages.text("stopped"),
        }),
      )
    })
  return { halt, stop }
}
