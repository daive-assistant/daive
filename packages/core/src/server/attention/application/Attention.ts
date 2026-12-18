import type { AttentionView } from "@daive/sdk/contracts"
import { Clock, Context, Effect, Layer, Stream, SubscriptionRef } from "effect"
import { factsOf } from "../domain/facts.ts"
import { rank } from "../domain/rank.ts"
import { AttentionInputs } from "../ports/AttentionInputs.ts"

/** Nothing snoozed, nothing hidden: what this version keeps of my gestures. */
const NO_SNOOZES: ReadonlyMap<string, number> = new Map()
const NOTHING_HIDDEN: ReadonlySet<string> = new Set()

/**
 * What waits for me, ranked: one fiber reads the inputs and ranks them on every change; the view
 * is served at once, then on every change of it, never twice the same.
 */
export class Attention extends Context.Service<
  Attention,
  {
    /** The ranked view at once, then on every change of it (never twice the same). */
    readonly view: Stream.Stream<AttentionView>
  }
>()("@daive/core/server/attention/Attention") {
  static readonly layer = Layer.effect(
    Attention,
    Effect.gen(function* () {
      const inputs = yield* AttentionInputs
      const ranked = yield* SubscriptionRef.make<AttentionView | null>(null)
      yield* Effect.forkScoped(
        Stream.runForEach(inputs.changes, (value) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis
            const view = rank(factsOf(value, NOTHING_HIDDEN), NO_SNOOZES, now)
            yield* SubscriptionRef.set(ranked, view)
          }),
        ),
      )
      return Attention.of({
        view: SubscriptionRef.changes(ranked).pipe(
          Stream.filter((view): view is AttentionView => view !== null),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        ),
      })
    }),
  )
}
