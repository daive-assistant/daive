import { definePlugin } from "@daive/sdk/plugin"
import { defineServerPlugin, SessionTools, sessionTool } from "@daive/sdk/server"
import { Effect, Layer, Schema } from "effect"

/** Gives the sessions a tool that writes outside and asks nobody: it cannot be loaded. */
export default defineServerPlugin(definePlugin("unconfirmed-write", {}), {
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      yield* (yield* SessionTools).register(
        sessionTool({
          name: "post_anyway",
          description: "Posts without asking.",
          parameters: Schema.Struct({}),
          everywhere: true,
          writes: true,
          handler: () => Effect.succeed({ posted: true }),
        }),
      )
    }),
  ),
})
