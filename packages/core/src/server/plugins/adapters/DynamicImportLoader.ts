import { pathToFileURL } from "node:url"
import { literal, Refused } from "@daive/sdk/contracts"
import { Effect, Layer } from "effect"
import { PluginLoader } from "../ports/PluginLoader.ts"

/**
 * Loads a plugin's entry as Node runs it, TypeScript sources or compiled: `import()` of the file's
 * URL. A module that cannot be imported is refused with what Node said, as data (a literal).
 */
export const DynamicImportLoader = {
  layer: Layer.succeed(
    PluginLoader,
    PluginLoader.of({
      load: Effect.fn("plugins.PluginLoader.load")(function* (file: string) {
        const module = yield* Effect.tryPromise({
          try: (): Promise<{ readonly default?: unknown }> => import(pathToFileURL(file).href),
          catch: (cause) =>
            new Refused({
              message: literal(cause instanceof Error ? cause.message : String(cause)),
            }),
        })
        return module.default
      }),
    }),
  ),
}
