import { existsSync, realpathSync } from "node:fs"
import { dirname, isAbsolute, join, relative, sep } from "node:path"
import { pathToFileURL } from "node:url"
import { literal, Refused } from "@daive/sdk/contracts"
import { Effect, Layer } from "effect"
import { PluginLoader } from "../ports/PluginLoader.ts"
import { errorLineOf, GENERATION_PARAM, installGenerationHook } from "./GenerationHook.ts"

const realOf = (path: string): string => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

const isInside = (path: string, folder: string): boolean => {
  const inside = relative(folder, path)
  return inside !== "" && inside !== ".." && !inside.startsWith(`..${sep}`) && !isAbsolute(inside)
}

/** The folder of the plugin `file` is of: the nearest that holds its manifest, else its own. */
const pluginFolderOf = (file: string): string => {
  for (let folder = dirname(file); dirname(folder) !== folder; folder = dirname(folder)) {
    if (existsSync(join(folder, "daive-plugin.json"))) return folder
  }
  return dirname(file)
}

/**
 * Imports `url`, refused with what Node said as data (a literal): one line, the place in
 * `directory` where it broke when the stack says it (`errorLineOf`).
 */
const importOf = (url: string, directory: string) =>
  Effect.tryPromise({
    try: (): Promise<{ readonly default?: unknown }> => import(url),
    catch: (cause) => new Refused({ message: literal(errorLineOf(cause, directory)) }),
  }).pipe(Effect.map((module) => module.default))

/**
 * Loads a plugin's entry as Node runs it, TypeScript sources or compiled: `import()` of the file's
 * URL. A module that cannot be imported is refused with what Node said, as data (a literal).
 *
 * `layer` imports each file once, as Node keeps it: a changed plugin needs a restart.
 * `layerRenewing(folders)` (the folders of the project's own plugins, real paths) can import a
 * plugin of them again: it installs the generation hook once (`GenerationHook.ts`), and each
 * `renew` of a folder gives its next imports a new generation, counted per folder, failed ones
 * too, so that a number is never used twice. Before any renewal no URL carries a generation: the
 * first load is the one of a server that cannot reload.
 */
export const DynamicImportLoader = {
  layer: Layer.succeed(
    PluginLoader,
    PluginLoader.of({
      load: Effect.fn("plugins.PluginLoader.load")(function* (file: string) {
        return yield* importOf(pathToFileURL(file).href, pluginFolderOf(realOf(file)))
      }),
      renew: null,
      renews: () => false,
    }),
  ),
  layerRenewing: (folders: ReadonlyArray<string>) =>
    Layer.effect(
      PluginLoader,
      Effect.gen(function* () {
        /** The folders served: those given, and any other a renewal names. */
        const served = [...folders]
        /** The folders given: the project's own plugins, which a renewal reloads whole. */
        const own = new Set(folders)
        yield* Effect.sync(() => installGenerationHook(served))
        /** How many times each folder was renewed: its next generation's number. */
        const renewals = new Map<string, number>()
        const folderOf = (path: string) => served.find((folder) => isInside(path, folder))
        return PluginLoader.of({
          load: Effect.fn("plugins.PluginLoader.load")(function* (file: string) {
            const real = realOf(file)
            const folder = folderOf(real)
            const generation = folder === undefined ? 0 : (renewals.get(folder) ?? 0)
            const url = pathToFileURL(real).href
            return yield* importOf(
              generation === 0 ? url : `${url}?${GENERATION_PARAM}=${generation}`,
              folder ?? pluginFolderOf(real),
            )
          }),
          renew: Effect.fn("plugins.PluginLoader.renew")(function* (directory: string) {
            const folder = realOf(directory)
            yield* Effect.sync(() => {
              if (!served.includes(folder)) {
                served.push(folder)
                installGenerationHook([folder])
              }
              renewals.set(folder, (renewals.get(folder) ?? 0) + 1)
            })
          }),
          renews: (directory) => own.has(realOf(directory)),
        })
      }),
    ),
}
