import { dirname, isAbsolute, join, normalize, sep } from "node:path"
import * as Sdk from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Path } from "effect"
import { AppInfo, Home, PLUGINS_DATA_FOLDER } from "../platform/index.ts"
import { PluginEnvFactory, type PluginIdentity } from "../plugins/index.ts"

/**
 * A file `name` of a plugin's data folder, as the home names it (`data/<id>/<name>`). A name that
 * is absolute or climbs out of the folder is a bug of the plugin: it dies, which fails what asked.
 */
const homeNameOf = (id: string, name: string) => {
  const inside = normalize(name)
  return isAbsolute(inside) || inside === ".." || inside.startsWith(`..${sep}`) || inside === "."
    ? Effect.die(
        new Error(`The plugin ${id} asked for the file "${name}", outside its own data folder.`),
      )
    : Effect.succeed(join(PLUGINS_DATA_FOLDER, id, inside))
}

/**
 * The SDK's facets, each built per plugin from the core services and bound to the plugin's id:
 * what it knows of itself (`PluginContext`), its own versioned files (`PluginFiles`, files of the
 * home kept as the core keeps its own), and the platform's `FileSystem` and `Path`.
 */
export const PluginEnvLive = Layer.effect(
  PluginEnvFactory,
  Effect.gen(function* () {
    const home = yield* Home
    const info = yield* AppInfo
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const shared = Context.make(FileSystem.FileSystem, fs).pipe(Context.add(Path.Path, path))

    return PluginEnvFactory.of({
      make: Effect.fn("app.PluginEnvFactory.make")(function* (plugin: PluginIdentity) {
        const { id } = plugin.manifest
        const dataDirectory = yield* home.dataOf(id)
        const files = Sdk.PluginFiles.of({
          file: (name, spec) =>
            Effect.gen(function* () {
              const named = yield* homeNameOf(id, name)
              yield* home.folder(dirname(named))
              return yield* home.file(named, spec)
            }).pipe(
              Effect.catchTag("HomeFileTooNew", (tooNew) =>
                Effect.fail(
                  new Sdk.FileTooNew({
                    path: tooNew.path,
                    found: tooNew.found,
                    known: tooNew.known,
                  }),
                ),
              ),
              Effect.withSpan("app.PluginFiles.file", { attributes: { plugin: id } }),
            ),
          remove: Effect.fn("app.PluginFiles.remove")(function* (name: string) {
            yield* home.remove(yield* homeNameOf(id, name))
          }),
        })
        return shared.pipe(
          Context.add(Sdk.PluginContext, {
            manifest: plugin.manifest,
            directory: plugin.directory,
            dataDirectory,
            mode: info.mode,
          }),
          Context.add(Sdk.PluginFiles, files),
        )
      }),
    })
  }),
)
