import { CORE_SOURCE } from "@daive/sdk/contracts"
import { Effect, Layer, Stream, SubscriptionRef } from "effect"
import { AttentionInputs } from "../attention/index.ts"
import { NotificationCenter } from "../notifications/index.ts"
import { Radar } from "../radar/index.ts"
import { Reviews } from "../reviews/index.ts"
import { RunStore, Runs } from "../runs/index.ts"
import { HeldSessions } from "../sessions/index.ts"

/**
 * What the desk ranks, read where it is kept: the sessions held, the runs, the core's unread
 * notices (what is done and unread is a notice nobody read yet), the reviews Claude answered,
 * read in their files, and the collisions the radar shows. Emitted once each of the four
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
    const reviews = yield* Reviews
    const radar = yield* Radar
    return AttentionInputs.of({
      changes: Stream.zipLatestAll(
        sessions.changes,
        SubscriptionRef.changes(runs.runs),
        center.changes,
        reviews.answered,
        radar.changes,
      ).pipe(
        Stream.map(([held, all, notices, answered, watched]) => ({
          sessions: held,
          runs: [...all.values()],
          notices: notices.filter(
            (notice) => notice.source === CORE_SOURCE && notice.readAt === null,
          ),
          reviews: answered,
          collisions: watched.collisions,
        })),
      ),
      dismissRun: (id) => Effect.ignore(moves.dismiss(id)),
      markRead: (ids) => center.markRead(ids),
    })
  }),
)
