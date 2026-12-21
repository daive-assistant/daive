import { isEnded, Refused, type Run, RunMessages } from "@daive/sdk/contracts"
import { Effect, Fiber, SubscriptionRef } from "effect"
import { moved } from "../domain/runRecord.ts"
import type { LinkedSessions } from "../ports/LinkedSessions.ts"
import { type RunReceipts, sealed } from "./RunReceipts.ts"
import type { RunStore } from "./RunStore.ts"

/**
 * Stop, without its kind's cancel path (the `Launcher` decides): `halt` interrupts the run's body
 * first, so that nothing it does after can end the run another way (a body that follows its step
 * would see the step end and return, ending the run `succeeded`); then it stops the run's live
 * children, each the same way, and halts its linked sessions (`LinkedSessions.halt`: their turns
 * stop, and a process with tasks still alive closes with them; the sessions stay); `stop` then ends
 * it `cancelled`, with what Daive saw its sessions do (`RunReceipts.close`). A run that ended is
 * refused.
 */
export const stopRunWith = (
  store: RunStore["Service"],
  sessions: LinkedSessions["Service"],
  receipts: RunReceipts["Service"],
) => {
  const halt = (run: Run): Effect.Effect<void> =>
    Effect.gen(function* () {
      const fiber = yield* store.fiberOf(run.id)
      if (fiber !== undefined) yield* Fiber.interrupt(fiber)
      yield* store.untrack(run.id)
      const children = [...(yield* SubscriptionRef.get(store.runs)).values()].filter(
        (it) => it.parent === run.id && !isEnded(it.status),
      )
      yield* Effect.forEach(children, (child) => Effect.ignore(stop(child.id)), { discard: true })
      // A linked session's turn stops too, and what it left in its background; the session stays.
      const now = yield* Effect.orDie(store.get(run.id))
      yield* Effect.forEach(now.sessions, (session) => Effect.ignore(sessions.halt(session)), {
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
      const seen = yield* receipts.close(yield* store.get(id))
      yield* store.update(id, (current, now) =>
        sealed(
          current,
          moved(current, "cancelled", now, {
            waits: [],
            error: RunMessages.text("stopped"),
          }),
          seen,
        ),
      )
    })
  return { halt, stop }
}
