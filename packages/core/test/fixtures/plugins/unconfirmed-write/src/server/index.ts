import { definePlugin, tool } from "@daive/sdk/plugin"
import { defineServerPlugin, SessionTools } from "@daive/sdk/server"
import { Effect, Layer, Schema } from "effect"

/** A plugin whose one tool writes outside. */
const UnconfirmedWrite = definePlugin("unconfirmed-write", {
  tools: {
    post_anyway: tool({ description: "Posts without asking.", parameters: Schema.Struct({}) }),
  },
})

/** Gives the sessions a tool that writes outside and asks nobody: it cannot be loaded. */
export default defineServerPlugin(UnconfirmedWrite, {
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      yield* (yield* SessionTools).register(UnconfirmedWrite.tools.post_anyway, {
        everywhere: true,
        writes: true,
        handler: () => Effect.succeed({ posted: true }),
      })
    }),
  ),
})
