import { PLUGIN_RPC_PREFIX } from "@daive/sdk/contracts"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { Plugins } from "../plugins/index.ts"

/** The RPCs of each loaded plugin, on a WebSocket of its own: a plugin that is not, has none. */
export const PluginRpcRoute = Layer.unwrap(
  Effect.gen(function* () {
    const plugins = yield* Plugins
    return HttpRouter.add("GET", `${PLUGIN_RPC_PREFIX}/:id`, () =>
      Effect.gen(function* () {
        const { id } = yield* HttpRouter.params
        const endpoint = id === undefined ? null : yield* plugins.rpcOf(id)
        return endpoint === null
          ? HttpServerResponse.text("No such plugin", { status: 404 })
          : yield* endpoint
      }),
    )
  }),
)
