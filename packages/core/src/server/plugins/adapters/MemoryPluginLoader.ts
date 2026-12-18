import { dirname } from "node:path"
import { literal, Refused } from "@daive/sdk/contracts"
import { Effect, Layer, Ref } from "effect"
import { PluginLoader } from "../ports/PluginLoader.ts"
import { errorLineOf } from "./GenerationHook.ts"

/**
 * A loader for tests: the default export of each file is what `modules` holds for it now, read at
 * every `load`, so that a test changes a plugin's code by setting it. An `Error` held for a file
 * is a module that does not import; a file it does not hold is refused. It can always renew: a
 * renewal changes nothing, `modules` is the code as it is.
 */
export const MemoryPluginLoader = {
  layer: (modules: Ref.Ref<ReadonlyMap<string, unknown>>) =>
    Layer.succeed(
      PluginLoader,
      PluginLoader.of({
        load: Effect.fn("plugins.PluginLoader.load")(function* (file: string) {
          const held = (yield* Ref.get(modules)).get(file)
          if (held === undefined) {
            return yield* new Refused({ message: literal(`Cannot find module '${file}'`) })
          }
          if (held instanceof Error) {
            // Its plugin's folder, as a plugin's entry lies in it: `<folder>/src/…`.
            const at = file.lastIndexOf("/src/")
            const folder = at === -1 ? dirname(file) : file.slice(0, at)
            return yield* new Refused({ message: literal(errorLineOf(held, folder)) })
          }
          return held
        }),
        renew: Effect.fn("plugins.PluginLoader.renew")(function* (_directory: string) {
          yield* Effect.void
        }),
        renews: () => true,
      }),
    ),
}
