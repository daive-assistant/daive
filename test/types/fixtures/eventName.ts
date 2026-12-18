import { Effect } from "effect"
import { Journal } from "../../../packages/sdk/src/server/index.ts"
import { Incidents } from "./plugin.ts"

/** An event's name, mistyped. */
export const append = Effect.gen(function* () {
  return yield* (yield* Journal).append(Incidents.events.incident.resolvd, { id: "1", data: {} })
})
