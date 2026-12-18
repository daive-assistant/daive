import type { AttentionView } from "@daive/sdk/contracts"
import { Clock, Context, Effect, Layer, Ref, Semaphore, Stream, SubscriptionRef } from "effect"
import { Home } from "../../platform/index.ts"
import {
  ATTENTION_FILE_NAME,
  ATTENTION_FILE_SPEC,
  hiddenOf,
  withHidden,
} from "../domain/attentionFile.ts"
import { type AttentionInputsValue, doneOf, factsOf } from "../domain/facts.ts"
import { rank } from "../domain/rank.ts"
import { AttentionInputs } from "../ports/AttentionInputs.ts"

/** Nothing snoozed: what this version keeps of my snoozes. */
const NO_SNOOZES: ReadonlyMap<string, number> = new Map()

/**
 * What waits for me, ranked: one fiber reads the inputs and ranks them on every change; the view
 * is served at once, then on every change of it, never twice the same. What I did to its lines is
 * kept in `attention.json`, by their ids.
 */
export class Attention extends Context.Service<
  Attention,
  {
    /** The ranked view at once, then on every change of it (never twice the same). */
    readonly view: Stream.Stream<AttentionView>
    /**
     * Does the `done` of each line `ids`: dismisses a broken run, reads a notice (and those of a
     * run's sessions), hides a session a restart cut. One no longer there, or with no `done`, is
     * skipped.
     */
    readonly done: (ids: ReadonlyArray<string>) => Effect.Effect<void>
  }
>()("@daive/core/server/attention/Attention") {
  static readonly layer = Layer.effect(
    Attention,
    Effect.gen(function* () {
      const inputs = yield* AttentionInputs
      const file = yield* (yield* Home).file(ATTENTION_FILE_NAME, ATTENTION_FILE_SPEC)
      const latest = yield* Ref.make<AttentionInputsValue | null>(null)
      const ranked = yield* SubscriptionRef.make<AttentionView | null>(null)
      // One ranking at a time: a view computed before a hide is never set after it.
      const ranking = yield* Semaphore.make(1)

      /** Ranks the latest inputs with what I hid, now. */
      const rankAgain = ranking.withPermits(1)(
        Effect.gen(function* () {
          const value = yield* Ref.get(latest)
          if (value === null) return
          const hidden = hiddenOf(yield* file.read)
          const now = yield* Clock.currentTimeMillis
          yield* SubscriptionRef.set(ranked, rank(factsOf(value, hidden), NO_SNOOZES, now))
        }),
      )

      yield* Effect.forkScoped(
        Stream.runForEach(inputs.changes, (value) =>
          Ref.set(latest, value).pipe(Effect.andThen(rankAgain)),
        ),
      )

      return Attention.of({
        view: SubscriptionRef.changes(ranked).pipe(
          Stream.filter((view): view is AttentionView => view !== null),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        ),

        done: Effect.fn("attention.Attention.done")(function* (ids: ReadonlyArray<string>) {
          const value = yield* Ref.get(latest)
          if (value === null) return
          const facts = factsOf(value, hiddenOf(yield* file.read))
          const todo = doneOf(value, facts, ids)
          yield* Effect.forEach(todo.dismiss, inputs.dismissRun, { discard: true })
          if (todo.read.length > 0) yield* inputs.markRead(todo.read)
          if (todo.hide.length > 0) {
            const now = yield* Clock.currentTimeMillis
            yield* file.update((content) => withHidden(content, todo.hide, now))
            yield* rankAgain
          }
        }),
      })
    }),
  )
}
