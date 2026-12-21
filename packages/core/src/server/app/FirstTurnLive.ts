import { Effect, Layer } from "effect"
import { Baselines } from "../reviews/index.ts"
import { FirstTurn } from "../sessions/index.ts"

/**
 * The `FirstTurn` of the app: as a session's first turn begins, the review takes the checkout as
 * it was (`Baselines`), the start of "All changes". The sessions know nothing of the review.
 */
export const FirstTurnLive = Layer.effect(
  FirstTurn,
  Effect.gen(function* () {
    const baselines = yield* Baselines
    return FirstTurn.of({
      begins: Effect.fn("app.FirstTurn.begins")(function* (session) {
        yield* baselines.begin(session)
      }),
    })
  }),
)
