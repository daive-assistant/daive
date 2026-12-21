import { ClockRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { Alarms } from "../application/Alarms.ts"

/** `ClockRpcs`: what the clock tells, and when Daive ran, as `Alarms` keeps them. */
export const ClockHandlers = ClockRpcs.toLayer(
  Effect.gen(function* () {
    const alarms = yield* Alarms
    return ClockRpcs.of({
      WatchClock: () => alarms.view,
      ListPresence: ({ days }) => alarms.presence(days),
    })
  }),
)
