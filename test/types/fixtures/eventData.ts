import { Effect } from "effect"
import { Journal } from "../../../packages/sdk/src/server/index.ts"
import { Incidents } from "./plugin.ts"

/** An event's data, with a value its field does not take. */
export const append = Effect.gen(function* () {
  return yield* (yield* Journal).append(Incidents.events.incident.opened, {
    id: "1",
    data: { impact: "severe" },
  })
})
