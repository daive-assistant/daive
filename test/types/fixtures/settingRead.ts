import { Effect } from "effect"
import { PluginSettings } from "../../../packages/sdk/src/server/index.ts"
import { Incidents } from "./plugin.ts"

/** A value read under a name the plugin does not declare. */
export const read = Effect.gen(function* () {
  const { pollEverySecond } = yield* (yield* PluginSettings).read(Incidents.settings)
  return pollEverySecond
})
