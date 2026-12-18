import { Effect, Layer } from "effect"
import { Alarms } from "../clock/index.ts"

/**
 * Opens the clock's gate, last: once the rules, the sessions and the plugins have set their alarms
 * again, so that a plugin's late rule never rings before its action exists. A plugin that does not
 * load does not hold it: the bound of its load applies.
 */
export const ClockStart = Layer.effectDiscard(
  Effect.gen(function* () {
    yield* (yield* Alarms).start
  }),
)
