import { Effect, Layer } from "effect"
import { FirstTurn } from "../ports/FirstTurn.ts"

/**
 * The `FirstTurn` that does nothing: what a test of the sessions alone may give them. The one of
 * the app takes the review's start (`app/FirstTurnLive.ts`).
 */
export const NoFirstTurn = {
  layer: Layer.succeed(
    FirstTurn,
    FirstTurn.of({ begins: Effect.fn("sessions.FirstTurn.begins")((_session) => Effect.void) }),
  ),
}
