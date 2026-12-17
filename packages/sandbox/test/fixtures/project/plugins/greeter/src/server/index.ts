import { literal } from "@daive/sdk/i18n"
import { defineServerPlugin, PluginContext } from "@daive/sdk/server"
import { Effect, FileSystem, Layer, Path } from "effect"

/** What it writes at load in its folder for what the person writes with it. */
export const AUTHORED_FILE = "loaded.json"

/**
 * Its settings, which its sandbox entry seeds, and a file it writes at load where it keeps what
 * the person writes with it: in a sandbox, under the sandbox's home.
 */
export default defineServerPlugin({
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const { authoredDirectory } = yield* PluginContext
      yield* Effect.orDie(fs.makeDirectory(authoredDirectory, { recursive: true }))
      yield* Effect.orDie(
        fs.writeFileString(path.join(authoredDirectory, AUTHORED_FILE), '{ "version": 1 }\n'),
      )
    }),
  ),
  settings: [
    { type: "text", name: "greeting", label: literal("Greeting"), default: "Hello" },
    { type: "secret", name: "apiKey", label: literal("API key") },
  ],
})
