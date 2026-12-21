import type { Session } from "@daive/sdk/contracts"
import { Context, Effect, Layer } from "effect"
import { GitReads, GitSnapshots } from "../../workspaces/index.ts"
import { ReviewStore } from "./ReviewStore.ts"

/**
 * Where a session's changes start: the checkout as it was when its first turn began, taken in
 * Daive's own store (`GitSnapshots`) and kept as the `baseline` of its review's file. Called by the
 * sessions through their `FirstTurn` port (`app/FirstTurnLive.ts`): it needs neither the sessions
 * nor the review's service, so there is no cycle.
 */
export class Baselines extends Context.Service<
  Baselines,
  {
    /**
     * Takes the checkout of `session` as the start of its changes, unless one of the same
     * checkout is kept already. Never fails: without it, the review reads against HEAD.
     */
    readonly begin: (session: Session) => Effect.Effect<void>
  }
>()("@daive/core/server/reviews/Baselines") {
  static readonly layer = Layer.effect(
    Baselines,
    Effect.gen(function* () {
      const store = yield* ReviewStore
      const snapshots = yield* GitSnapshots
      const git = yield* GitReads
      return Baselines.of({
        begin: Effect.fn("reviews.Baselines.begin")(function* (session: Session) {
          yield* Effect.gen(function* () {
            const root = yield* git.root(session.worktree?.path ?? session.cwd)
            if (root === null) return
            const file = yield* store.fileOf(session.id)
            const known = (yield* file.read).baseline
            if (known !== null && known.root === root) return
            const snapshot = yield* snapshots.take(root, session.id)
            yield* file.update((content) =>
              content.baseline !== null && content.baseline.root === root
                ? content
                : { ...content, baseline: snapshot },
            )
          }).pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("The start of a session's changes was not taken", cause),
            ),
          )
        }),
      })
    }),
  )
}
