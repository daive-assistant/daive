import { defineServerPlugin, PluginContext } from "@daive/sdk/server"
import { Effect, FileSystem, Layer, Path } from "effect"
import { Greeter } from "../shared/plugin.ts"

/** What it writes at load in its folder for what the person writes with it. */
export const AUTHORED_FILE = "loaded.json"

/** What it writes at load in its data folder: Claude Code's folder, as the core gave it. */
export const CLAUDE_DIRECTORY_FILE = "claude-directory.txt"

/**
 * Its settings, which its sandbox entry seeds, and a file it writes at load where it keeps what
 * the person writes with it: in a sandbox, under the sandbox's home.
 */
export default defineServerPlugin(Greeter, {
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const { authoredDirectory, claudeDirectory, dataDirectory } = yield* PluginContext
      yield* Effect.orDie(fs.makeDirectory(authoredDirectory, { recursive: true }))
      yield* Effect.orDie(
        fs.writeFileString(path.join(authoredDirectory, AUTHORED_FILE), '{ "version": 1 }\n'),
      )
      yield* Effect.orDie(fs.makeDirectory(dataDirectory, { recursive: true }))
      yield* Effect.orDie(
        fs.writeFileString(path.join(dataDirectory, CLAUDE_DIRECTORY_FILE), `${claudeDirectory}`),
      )
    }),
  ),
})
