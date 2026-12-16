import { PluginRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { Plugins } from "../application/PluginHost.ts"

/** `PluginRpcs`: each handler hands over to `Plugins`. */
export const PluginHandlers = PluginRpcs.toLayer(
  Effect.gen(function* () {
    const plugins = yield* Plugins
    return PluginRpcs.of({
      WatchPlugins: () => plugins.changes,
    })
  }),
)
