import { CORE_SOURCE } from "@daive/sdk/contracts"
import { Effect, Layer, Stream, SubscriptionRef } from "effect"
import { AttentionInputs } from "../attention/index.ts"
import { NotificationCenter } from "../notifications/index.ts"
import { RunStore, Runs } from "../runs/index.ts"
import { HeldSessions } from "../sessions/index.ts"

/**
 * What the desk ranks, read where it is kept: the sessions held, the runs, and the core's unread
 * notices (what is done and unread is a notice nobody read yet). Emitted once each of the three
 * was read, then on every change of one. "Done" dismisses a run through `Runs` (its refusal, a run
 * that no longer waits, is no error: it is done already) and reads through the notifications. The
 * app wires it: attention knows none of them.
 */
export const AttentionInputsLive = Layer.effect(
  AttentionInputs,
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    const runs = yield* RunStore
    const moves = yield* Runs
    const center = yield* NotificationCenter
    return AttentionInputs.of({
      changes: Stream.zipLatestAll(
        sessions.changes,
        SubscriptionRef.changes(runs.runs),
        center.changes,
      ).pipe(
        Stream.map(([held, all, notices]) => ({
          sessions: held,
          runs: [...all.values()],
          notices: notices.filter(
            (notice) => notice.source === CORE_SOURCE && notice.readAt === null,
          ),
        })),
      ),
      dismissRun: (id) => Effect.ignore(moves.dismiss(id)),
      markRead: (ids) => center.markRead(ids),
    })
  }),
)
