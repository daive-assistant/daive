import { defineServerPlugin, PluginContext, PluginFiles, Plugins } from "@daive/sdk/server"
import { Effect, Schema, Stream } from "effect"
import { GreeterRpcs } from "../shared/rpcs.ts"

/** How many greetings it gave, kept in its data folder. */
const Count = Schema.Struct({ version: Schema.Literal(1), count: Schema.Number })

export default defineServerPlugin({
  rpcs: GreeterRpcs,
  layer: GreeterRpcs.toLayer(
    Effect.gen(function* () {
      const context = yield* PluginContext
      const plugins = yield* Plugins
      const file = yield* (yield* PluginFiles).file("greetings/count.json", {
        schema: Count,
        version: 1,
        empty: { version: 1, count: 0 },
      })
      return GreeterRpcs.of({
        Greet: ({ name }) =>
          Effect.gen(function* () {
            const { count } = yield* file.update((value) => ({ ...value, count: value.count + 1 }))
            yield* Effect.logInfo("Greeted someone")
            return `Hello, ${name} (#${count})`
          }),
        About: () =>
          Effect.gen(function* () {
            const listed = yield* plugins.changes.pipe(Stream.runHead)
            return {
              id: context.manifest.id,
              mode: context.mode,
              dataDirectory: context.dataDirectory,
              plugins: listed._tag === "Some" ? listed.value.map((one) => one.manifest.id) : [],
            }
          }),
      })
    }),
  ),
})
