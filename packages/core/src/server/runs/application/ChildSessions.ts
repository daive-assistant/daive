import { Effect, Layer, Option, Stream, SubscriptionRef } from "effect"
import { childSessionsToClose, rootsOver } from "../domain/childSessions.ts"
import { RUN_ATTRIBUTE } from "../domain/spans.ts"
import { LinkedSessions } from "../ports/LinkedSessions.ts"
import { RunStore } from "./RunStore.ts"

/**
 * Once a run with no parent is over for good (`succeeded`, `cancelled`), the sessions its
 * steps opened (child runs, theirs…) are closed, and the worktrees Daive owns for them removed
 * (`Sessions.close(…, "remove")`); a step that ends after it, the same. A closing refused (a
 * session at work, a worktree where work would be lost) leaves that session as it is, logged:
 * nothing is forced. The root's own sessions stay, and those of a step still under way,
 * interrupted or failed (`childSessionsToClose`). Only what ends while Daive runs: a restart
 * closes nothing.
 */
export const ChildSessionsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* RunStore
    const sessions = yield* LinkedSessions
    const layerScope = yield* Effect.scope

    const close = Effect.fn("runs.ChildSessions.close")(function* (root: string) {
      yield* Effect.annotateCurrentSpan(RUN_ATTRIBUTE, root)
      const all = yield* SubscriptionRef.get(store.runs)
      const held = new Set((yield* sessions.list).map((session) => session.id))
      const closing = childSessionsToClose(all, root).filter((id) => held.has(id))
      yield* Effect.annotateCurrentSpan("sessions.count", closing.length)
      yield* Effect.forEach(
        closing,
        (session) =>
          sessions
            .close(session, "remove")
            .pipe(
              Effect.catch((refused) =>
                Effect.logInfo("A step's session stays: closing it was refused", refused).pipe(
                  Effect.annotateLogs({ owner: "core.runs", run: root, session }),
                ),
              ),
            ),
        { discard: true },
      )
    })

    yield* Effect.forkIn(
      SubscriptionRef.changes(store.runs).pipe(
        Stream.zipWithPrevious,
        Stream.runForEach(([before, after]) =>
          Option.isNone(before)
            ? Effect.void
            : Effect.forEach(
                rootsOver(before.value, after),
                (root) =>
                  close(root).pipe(
                    Effect.catchCause((cause) =>
                      Effect.logWarning("The sessions of a run's steps could not be closed", cause),
                    ),
                  ),
                { discard: true },
              ),
        ),
      ),
      layerScope,
    )
  }),
)
