import { Effect, Layer } from "effect"
import { Alarms } from "../clock/index.ts"
import { RunClock } from "../runs/index.ts"

/**
 * The runs' port to the clock (`RunClock`), wired on the core's one clock: the contexts know each
 * other only through the app.
 */
export const RunClockLive = Layer.effect(
  RunClock,
  Effect.gen(function* () {
    const alarms = yield* Alarms
    return RunClock.of({ sleepUntil: alarms.sleepUntil })
  }),
)
