import { createRequire } from "node:module"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import type { CatalogSnapshot, InputSpec, Refused } from "@daive/sdk/contracts"
import { Catalog, PluginContext, Plugins, writeAtomically } from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Option, Path, Ref, Semaphore, Stream } from "effect"
import { inputDeclarationsOf } from "../../shared/declarations.ts"
import {
  type ScriptModule,
  type ScriptTypeLibrary,
  type ScriptTypes,
  scriptModuleOfPlugin,
} from "../../shared/rpcs.ts"
import {
  ACTIONS_SCRIPT_MODULE,
  type ScriptInfo,
  scriptModuleOf,
  TYPES_FOLDER,
  VARIABLES_SCRIPT_MODULE,
} from "../../shared/script.ts"
import {
  DAIVE_DECLARATIONS,
  DAIVE_FILE,
  inputFileOf,
  NEW_INPUT_FILE,
  NODE_FILE,
  NODE_SHIM,
  scriptOfTypesFile,
  scriptSchemaText,
  typesFilesOf,
} from "../domain/editorFiles.ts"
import {
  actionsModuleSourceOf,
  pluginModuleSourceOf,
  pluginOffersOf,
  variablesModuleSourceOf,
} from "../domain/generatedModules.ts"
import { runtimeModulesOf } from "../domain/modules.ts"
import { folderFilesOf } from "./folderFiles.ts"
import { Scripts } from "./Scripts.ts"

/** The folder of the data folder the generated modules are written in. */
export const MODULES_FOLDER = "modules"

/** The runtime's own modules (`daive:core`), by id, as files: `.ts` in a checkout, `.js` in a package. */
export const RUNTIME_MODULE_FILES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(runtimeModulesOf(import.meta.url)).map(([id, url]) => [id, fileURLToPath(url)]),
)

/** The file an editor reads the types of `file` from: its declarations beside a built `.js`. */
const declarationsOf = (file: string): string =>
  file.endsWith(".js") ? `${file.slice(0, -".js".length)}.d.ts` : file

/**
 * The folder Node's types are installed in, for this plugin: `@types/node`, found as Node finds
 * it from here. `null` when it is not there (VS Code then looks beside the project).
 */
const nodeTypesFolder = (): string | null => {
  try {
    return dirname(dirname(createRequire(import.meta.url).resolve("@types/node/package.json")))
  } catch {
    return null
  }
}

/** What the catalog says that the modules are made from. */
type CatalogPart = Pick<CatalogSnapshot, "launchables" | "functions" | "stores" | "variables">

/**
 * What the editors of the scripts are given, all made from the catalog and the scripts of the
 * moment, and each file written only when its text changed:
 *
 * - the generated modules in the plugin's data folder (`modules/actions.ts` for `daive:actions`,
 *   `modules/variables.ts` for `daive:variables`,
 *   `modules/<plugin>.ts` for each plugin with functions or a store), which a script imports and the runner
 *   maps by id;
 * - beside the scripts, `.types/` (git-ignored): each script's TypeScript project and `Input`, the
 *   global `Daive`, the schema of `script.json`, so that VS Code completes a script; written once
 *   the project has a script;
 * - for the web editor, the same types as text (`ListScriptTypes`), and each plugin's module as a
 *   list: its functions and its store (`ListScriptModules`).
 */
export class EditorFiles extends Context.Service<
  EditorFiles,
  {
    /**
     * The generated modules a script may import now, by id (`actions`, a plugin's id), as files
     * that say what the catalog says now.
     * `daive:core` is not one: it is the runtime's own (`RUNTIME_MODULE_FILES`).
     */
    readonly modules: Effect.Effect<Readonly<Record<string, string>>>
    /** The module each plugin with functions or a store gives scripts now. */
    readonly scriptModules: Effect.Effect<ReadonlyArray<ScriptModule>>
    /**
     * What the web editor completes the script `script` with; `null`: a script not saved yet.
     * Refused for a script that does not exist.
     */
    readonly types: (script: string | null) => Effect.Effect<ScriptTypes, Refused>
    /** Writes the modules and `.types` now, from the catalog and the scripts of the moment. */
    readonly sync: Effect.Effect<void>
  }
>()("@daive/plugin-scripts/EditorFiles") {
  static readonly layer = Layer.effect(
    EditorFiles,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const context = yield* PluginContext
      const catalog = yield* Catalog
      const plugins = yield* Plugins
      const scripts = yield* Scripts
      const { readText, isFolder, namesIn } = folderFilesOf(fs)

      const modulesFolder = path.join(context.dataDirectory, MODULES_FOLDER)
      const typesFolder = path.join(scripts.folder, TYPES_FOLDER)
      const schema = scriptSchemaText()
      const typeRoots = nodeTypesFolder()
      const writing = yield* Semaphore.make(1)

      const seenCatalog = yield* Ref.make<CatalogPart>({
        launchables: [],
        functions: [],
        stores: [],
        variables: [],
      })
      const pluginNames = yield* Ref.make<ReadonlyMap<string, string>>(new Map())
      const written = yield* Ref.make<Readonly<Record<string, string>>>({})

      /** Writes `content` to `file` unless it holds it already. */
      const writeChanged = (file: string, content: string) =>
        Effect.gen(function* () {
          if ((yield* readText(file)) === content) return
          yield* fs.makeDirectory(path.dirname(file), { recursive: true })
          yield* writeAtomically(file, content)
        }).pipe(Effect.provideService(FileSystem.FileSystem, fs))

      const logged = (what: string) =>
        Effect.catchCause((cause) => Effect.logWarning(`${what} could not be written`, cause))

      /** The modules of the catalog part `part`, by id: their file and their source. */
      const modulesOf = (part: CatalogPart, names: ReadonlyMap<string, string>) => [
        {
          id: ACTIONS_SCRIPT_MODULE,
          source: actionsModuleSourceOf(part.launchables),
        },
        { id: VARIABLES_SCRIPT_MODULE, source: variablesModuleSourceOf(part.variables) },
        ...pluginOffersOf(part).map(([plugin, offer]) => ({
          id: plugin,
          source: pluginModuleSourceOf(plugin, names.get(plugin) ?? plugin, offer),
        })),
      ]

      /**
       * The modules of the catalog as it is now, written; a module whose plugin gives nothing any
       * more goes. The catalog is read here, not where its changes are followed: what follows them
       * is a moment late, and a run started meanwhile would load a module that lacks a function.
       */
      const writeModules = Effect.gen(function* () {
        const now = yield* Stream.runHead(catalog.changes)
        if (Option.isSome(now)) {
          const { launchables, functions, stores, variables } = now.value
          yield* Ref.set(seenCatalog, { launchables, functions, stores, variables })
        }
        const made = modulesOf(yield* Ref.get(seenCatalog), yield* Ref.get(pluginNames))
        const files: Record<string, string> = {}
        for (const one of made) {
          const file = path.join(modulesFolder, `${one.id}.ts`)
          yield* writeChanged(file, one.source)
          files[one.id] = file
        }
        const kept = new Set(Object.values(files).map((file) => path.basename(file)))
        for (const name of yield* namesIn(modulesFolder)) {
          if (name.endsWith(".ts") && !kept.has(name)) {
            yield* fs.remove(path.join(modulesFolder, name), { force: true })
          }
        }
        yield* Ref.set(written, files)
      })

      /** Each module a script imports by specifier, and its file. */
      const specifierPaths = Effect.map(Ref.get(written), (files) =>
        Object.fromEntries(
          Object.entries({ ...RUNTIME_MODULE_FILES, ...files }).map(([id, file]) => [
            scriptModuleOf(id),
            file,
          ]),
        ),
      )

      /**
       * `.types`, for `listed`: written once there is a script (a project with none gets no
       * folder), or once the folder is there; the files of a script that is gone go.
       */
      const writeTypes = (listed: ReadonlyArray<ScriptInfo>) =>
        Effect.gen(function* () {
          if (listed.length === 0 && !(yield* isFolder(typesFolder))) return
          const files = typesFilesOf({
            scripts: listed.map((one) => ({ name: one.name, inputs: one.file.inputs })),
            project: { paths: yield* specifierPaths, typeRoots },
            schema,
          })
          for (const [name, content] of files) {
            yield* writeChanged(path.join(typesFolder, name), content)
          }
          const names = new Set(listed.map((one) => one.name))
          for (const name of yield* namesIn(typesFolder)) {
            const owner = scriptOfTypesFile(name)
            if (owner !== null && !names.has(owner)) {
              yield* fs.remove(path.join(typesFolder, name), { force: true })
            }
          }
        })

      const writeAll = writing.withPermits(1)(
        Effect.gen(function* () {
          yield* writeModules.pipe(logged("The modules of the scripts"))
          yield* writeTypes(yield* scripts.list).pipe(logged("The editors' files of the scripts"))
        }),
      )

      // The modules are there before anything else reads them: a script never imports a module
      // that is not written. Then each follows what it is made from.
      yield* writeAll
      yield* catalog.changes.pipe(
        Stream.map(
          (snapshot): CatalogPart => ({
            launchables: snapshot.launchables,
            functions: snapshot.functions,
            stores: snapshot.stores,
            variables: snapshot.variables,
          }),
        ),
        Stream.changesWith(
          (a, b) =>
            a.launchables === b.launchables &&
            a.functions === b.functions &&
            a.stores === b.stores &&
            a.variables === b.variables,
        ),
        Stream.runForEach(() => writeAll),
        Effect.forkScoped,
      )
      yield* plugins.changes.pipe(
        Stream.map(
          (all): ReadonlyMap<string, string> =>
            new Map(all.map((one) => [one.manifest.id, one.manifest.name])),
        ),
        Stream.runForEach((names) => Effect.andThen(Ref.set(pluginNames, names), writeAll)),
        Effect.forkScoped,
      )
      yield* scripts.changes.pipe(
        Stream.runForEach(() => writeAll),
        Effect.forkScoped,
      )

      const libraries = Effect.gen(function* () {
        const found: Array<ScriptTypeLibrary> = []
        for (const [specifier, file] of Object.entries(yield* specifierPaths).toSorted(([a], [b]) =>
          a.localeCompare(b),
        )) {
          const content = yield* readText(declarationsOf(file))
          if (content !== null) found.push({ specifier, path: file, content })
        }
        return found
      })

      const typesOf = (inputFile: string, inputs: ReadonlyArray<InputSpec>) =>
        Effect.map(
          libraries,
          (found): ScriptTypes => ({
            libraries: found,
            files: [
              { path: path.join(typesFolder, NODE_FILE), content: NODE_SHIM },
              { path: path.join(typesFolder, inputFile), content: inputDeclarationsOf(inputs) },
              { path: path.join(typesFolder, DAIVE_FILE), content: DAIVE_DECLARATIONS },
            ],
          }),
        )

      return EditorFiles.of({
        modules: writing.withPermits(1)(
          Effect.andThen(writeModules.pipe(logged("The modules of the scripts")), Ref.get(written)),
        ),
        scriptModules: Effect.gen(function* () {
          const part = yield* Ref.get(seenCatalog)
          const names = yield* Ref.get(pluginNames)
          return pluginOffersOf(part).map(([plugin, offer]) =>
            scriptModuleOfPlugin(plugin, names.get(plugin) ?? plugin, offer),
          )
        }),
        types: Effect.fn("scripts.EditorFiles.types")(function* (script: string | null) {
          if (script === null) return yield* typesOf(NEW_INPUT_FILE, [])
          const info = yield* scripts.get(script)
          return yield* typesOf(inputFileOf(info.name), info.file.inputs)
        }),
        sync: writeAll,
      })
    }),
  )
}
