import { defineServerPlugin, PluginFiles } from "@daive/sdk/server"
import { Effect, Schema } from "effect"
import { HelloMessages } from "../messages.ts"
import { HelloRpcs } from "../shared/rpcs.ts"

/** The one file the plugin keeps: how many greetings it has given. */
const Counter = Schema.Struct({ version: Schema.Literal(1), count: Schema.Number })

const handlers = HelloRpcs.toLayer(
  Effect.gen(function* () {
    const files = yield* PluginFiles
    const counter = yield* files.file("counter.json", {
      schema: Counter,
      version: 1,
      empty: { version: 1, count: 0 },
    })
    return {
      Greet: ({ name }) =>
        counter
          .update((value) => ({ ...value, count: value.count + 1 }))
          .pipe(
            Effect.map(({ count }) => ({
              text: HelloMessages.text("greeting", { name, count }),
              count,
            })),
          ),
    }
  }),
)

export default defineServerPlugin({ rpcs: HelloRpcs, layer: handlers })
