import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { Data, Effect, FileSystem, Schema } from "effect"
import { distinctSources, type PluginSource, sourceAt } from "./PluginSource.ts"

/**
 * A Daive project: a folder with a `daive.config.ts` that lists its plugins. `loadProject(root)`
 * reads it into a `ProjectDescriptor`, which is what a process is told of where it runs: nothing
 * writes the descriptor down, each process loads the root it was given.
 *
 * This file is also what a `daive.config.ts` imports (`defineConfig`), so a tool that bundles a
 * config (Vite's loader) holds a copy of its own: nothing here tells a config by a class or a
 * brand, only by its shape.
 */

/** The file at the root of a project that says what it is made of. */
export const PROJECT_CONFIG_FILE = "daive.config.ts"

/**
 * A project's state folder, by convention: the home of the Daive that runs it when nothing else
 * is said, in the project's folder and out of its git (the server checks it before it is made).
 */
export const PROJECT_STATE_FOLDER = ".daive"

/**
 * The values of a plugin's settings that a project fixes for the whole team: an object, keyed by
 * setting.
 */
export const PluginOptions = Schema.Record(Schema.String, Schema.Unknown)

/**
 * A plugin of a project: the name of an installed package (`@daive/plugin-todo`) or a folder,
 * relative to the project's (`./plugins/hello`); or that, with the options the project fixes for
 * it (`["./plugins/hello", { greeting: "Hi" }]`).
 */
export const PluginEntry = Schema.Union([
  Schema.String,
  Schema.Tuple([Schema.String, PluginOptions]),
])
export type PluginEntry = typeof PluginEntry.Type

/**
 * What a `daive.config.ts` says. Two keys, and any other is refused (`decodeProjectConfig`): a key
 * Daive would ignore today could then not be given a meaning tomorrow.
 */
export const ProjectConfig = Schema.Struct({
  /** The project's name. */
  name: Schema.String,
  /** Its plugins, each a `PluginEntry`. */
  plugins: Schema.Array(PluginEntry),
})
export type ProjectConfig = typeof ProjectConfig.Type

/**
 * The config of a project, as written: it returns what it is given. It is there for the types (a
 * key that does not exist, a name that is no string are told in the editor); `loadProject` decodes
 * whatever the file exports, written with it or not.
 */
export const defineConfig = (config: ProjectConfig): ProjectConfig => config

/** Decodes what a `daive.config.ts` exports, refusing a key the config does not have. */
export const decodeProjectConfig = Schema.decodeUnknownEffect(ProjectConfig, {
  onExcessProperty: "error",
  errors: "all",
})

/**
 * The modules the core and every plugin must hold as one: a service, a context or a hook of one
 * copy is unknown to another. One list, for the check `loadProject` runs on what is installed and
 * for the web build, which resolves each of them from one place.
 */
export const SHARED_MODULES = [
  "effect",
  "react",
  "react-dom",
  "@effect/atom-react",
  "@daive/sdk",
] as const

/** A project, resolved: where it is, and each of its plugins read from where it lies. */
export interface ProjectDescriptor {
  /** The project's folder, absolute: the one that holds `daive.config.ts`. */
  readonly root: string
  readonly name: string
  /** Its plugins, in the order the config lists them. */
  readonly plugins: ReadonlyArray<PluginSource>
}

/** What `loadProject` may find wrong with a project. */
export type ProjectProblem =
  /** The folder holds no `daive.config.ts`. */
  | "no-config"
  /** The file cannot be imported, or what it exports is not a config. */
  | "config"
  /** An entry of `plugins` names no folder and no installed package. */
  | "entry"
  /** An entry's folder holds no manifest, or one that cannot be read, or entries Daive refuses. */
  | "plugin"
  /** Two entries are plugins of one id. */
  | "duplicate-id"
  /** A plugin needs another one that the config does not list. */
  | "dependency"
  /** A shared module a plugin declares is not installed where the plugin finds it. */
  | "module-missing"
  /** A shared module is installed twice: one of those who hold it would load a copy of its own. */
  | "module-twice"

/** A project that cannot be loaded. Its message says what to fix, in English: it is for a terminal. */
export class ProjectRefused extends Data.TaggedError("ProjectRefused")<{
  readonly root: string
  readonly problem: ProjectProblem
  /** What is wrong and what to do about it. */
  readonly reason: string
}> {
  override get message(): string {
    return this.reason
  }
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const said = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause))

/** What a plugin entry is, said to whoever wrote one that is not. */
const ENTRY_SHAPE =
  'An entry is the name of a package or a folder ("./plugins/hello"), or a pair of that and the options the project fixes for it: ["./plugins/hello", { "greeting": "Hi" }].'

/** Why `entry` is no plugin entry, `undefined` when it is one. */
const entryProblem = (entry: unknown): string | undefined => {
  if (typeof entry === "string") return undefined
  if (!Array.isArray(entry)) return "is neither a string nor a pair"
  if (entry.length !== 2) {
    return `is a list of ${entry.length} ${entry.length === 1 ? "item" : "items"}, not a pair`
  }
  if (typeof entry[0] !== "string") return "does not start with a package name or a folder"
  if (!isRecord(entry[1])) return "has options that are not an object"
  return undefined
}

/** What is wrong with a config that does not decode, as a sentence that ends after a verb. */
const configProblem = (exported: unknown, decoded: string): string => {
  if (!isRecord(exported)) return `does not export a config by default: ${decoded}`
  const extra = Object.keys(exported).filter((key) => !(key in ProjectConfig.fields))
  if (extra.length > 0) {
    return `has ${extra.length === 1 ? "a key" : "keys"} a config does not have: ${extra.map((key) => `"${key}"`).join(", ")}`
  }
  const plugins = exported.plugins
  if (Array.isArray(plugins)) {
    for (const [index, entry] of plugins.entries()) {
      const problem = entryProblem(entry)
      if (problem !== undefined) {
        return `lists, at plugins[${index}], ${JSON.stringify(entry)}, which ${problem}. ${ENTRY_SHAPE} Correct it`
      }
    }
  }
  return `does not export a config by default: ${decoded}`
}

/** An entry of `plugins` that is a folder, not the name of a package. */
const isPath = (entry: string): boolean =>
  entry === "." || entry.startsWith("./") || entry.startsWith("../") || isAbsolute(entry)

/**
 * The folder of the package `name` as Node finds it from `from`: the first
 * `node_modules/<name>/package.json` walking up, with its links followed, so that one package is
 * one path however it was reached. Walked by hand because `require.resolve("<name>/package.json")`
 * fails on a package whose `exports` do not name that file, and several of ours have no `"."`.
 */
const packageFolder = Effect.fnUntraced(function* (from: string, name: string) {
  const fs = yield* FileSystem.FileSystem
  let folder = from
  for (;;) {
    // As Node does, a `node_modules` is not searched for one of its own.
    if (basename(folder) !== "node_modules") {
      const found = join(folder, "node_modules", name)
      if (yield* Effect.orElseSucceed(fs.exists(join(found, "package.json")), () => false)) {
        return yield* Effect.orElseSucceed(fs.realPath(found), () => found)
      }
    }
    const parent = dirname(folder)
    if (parent === folder) return undefined
    folder = parent
  }
})

/** The folder this file is in: where the server itself resolves a module from. */
const SERVER = fileURLToPath(new URL(".", import.meta.url))

/**
 * The package a project depends on to be one: it brings the server and the web shell, whose
 * build resolves the shared modules from its own folder.
 */
const CORE = "@daive/core"

/** The groups of a `package.json` an install of the package itself puts in its `node_modules`. */
const INSTALLED_GROUPS = ["dependencies", "devDependencies"] as const

/** Whether one of the `groups` of a `package.json` names the package `name`. */
const lists = (json: unknown, groups: ReadonlyArray<string>, name: string): boolean =>
  isRecord(json) &&
  groups.some((key) => {
    const group = json[key]
    return isRecord(group) && typeof group[name] === "string"
  })

/** The ranges a `package.json` asks of what an install gives it: its dependencies and its peers. */
const declaredBy = (json: unknown): ReadonlyMap<string, string> => {
  const declared = new Map<string, string>()
  if (!isRecord(json)) return declared
  for (const key of ["peerDependencies", "dependencies"]) {
    const group = json[key]
    if (!isRecord(group)) continue
    for (const [name, range] of Object.entries(group)) {
      if (typeof range === "string") declared.set(name, range)
    }
  }
  return declared
}

/** The peers a `package.json` says it runs without. */
const optionalPeersOf = (json: unknown): ReadonlySet<string> => {
  const meta = isRecord(json) ? json.peerDependenciesMeta : undefined
  if (!isRecord(meta)) return new Set()
  return new Set(
    Object.entries(meta).flatMap(([name, value]) =>
      isRecord(value) && value.optional === true ? [name] : [],
    ),
  )
}

/** Whether the folder `inner` is `outer` or lies in it. */
const within = (outer: string, inner: string): boolean => {
  const path = relative(outer, inner)
  return path === "" || (!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`))
}

/**
 * What to do about the module `name` that the plugin whose real folder is `folder` declares and
 * does not find. The module is looked for in each `node_modules` from that folder up, so what
 * installs it there depends on where the plugin lies, and the project's own `package.json` is the
 * answer only when its `node_modules` is on that way:
 * - a plugin installed in a `node_modules`: the `package.json` of the folder that holds that
 *   `node_modules`, which is the project's or a folder above it (and the project's again when
 *   that folder has none: a store the project's install fills);
 * - a plugin written in the project: the project's;
 * - a plugin written elsewhere and linked in (a package of a workspace): its own, among its
 *   `devDependencies`, since a peer is installed for whoever depends on a package, never for the
 *   package where it is written.
 */
const howToInstall = Effect.fnUntraced(function* (options: {
  /** The project's root as it was given, and its real path. */
  readonly root: string
  readonly realRoot: string
  /** The plugin's folder as its source names it, and its real path. */
  readonly directory: string
  readonly folder: string
  /** The plugin's `package.json`. */
  readonly json: unknown
  readonly name: string
  readonly range: string
}) {
  const fs = yield* FileSystem.FileSystem
  const { root, realRoot, directory, folder, json, name, range } = options
  const line = `"${name}": "${range}"`
  const toDependenciesOf = (file: string) =>
    `Add the line  ${line}  to the "dependencies" of ${file}, then install.`
  const ofProject = join(root, "package.json")

  const segments = folder.split(sep)
  const installed = segments.indexOf("node_modules")
  if (installed !== -1) {
    const holder = segments.slice(0, installed).join(sep) || sep
    const file = join(holder, "package.json")
    const isAbove =
      holder !== realRoot && (yield* Effect.orElseSucceed(fs.exists(file), () => false))
    return toDependenciesOf(isAbove ? file : ofProject)
  }
  if (within(realRoot, folder)) return toDependenciesOf(ofProject)
  const own = join(directory, "package.json")
  return lists(json, INSTALLED_GROUPS, name)
    ? `${own} asks for it already: install where that plugin is written (it is not in ${root}, whose package.json would change nothing).`
    : `Add the line  ${line}  to the "devDependencies" of ${own}, then install where that plugin is written: it is not in ${root}, whose package.json would change nothing, and a peer is installed for whoever depends on a package, not for the package itself.`
})

/**
 * One module identity. Each shared module is one copy for all who hold it: the server, the core
 * package where the project finds it (the web shell is built from its folder), the project's own
 * folder (what a plugin written in it imports through), and every plugin whose `package.json`
 * declares the module, each resolved from its real folder as Node does. The first of them, in that
 * order, to resolve a module says which copy it is: the core's wherever the core has one, and a
 * plugin's only for a module neither the core nor the project resolves. A second copy is refused
 * with both paths, and a module a plugin declares that is nowhere with what installs it
 * (`howToInstall`). A plugin that does not declare a module is not asked for it: it does not
 * import it.
 */
const oneCopyOfEach = Effect.fnUntraced(function* (
  root: string,
  plugins: ReadonlyArray<PluginSource>,
) {
  const fs = yield* FileSystem.FileSystem
  const real = (path: string) => Effect.orElseSucceed(fs.realPath(path), () => path)
  const held = new Map<string, { readonly path: string; readonly holder: string }>()
  /** Takes `path` as `holder`'s copy of `name`: the refusal when another holds another. */
  const hold = (name: string, path: string, holder: string): ProjectRefused | undefined => {
    const first = held.get(name)
    if (first === undefined) {
      held.set(name, { path, holder })
      return undefined
    }
    if (first.path === path) return undefined
    return new ProjectRefused({
      root,
      problem: "module-twice",
      reason: `"${name}" is installed twice: ${first.holder} loads ${first.path} and ${holder} loads ${path}. What one copy makes, the other does not know: ask for one version of "${name}" in every package.json, so that one copy is installed.`,
    })
  }

  const core = yield* packageFolder(root, CORE)
  const before = [
    { from: SERVER, holder: "the server" },
    ...(core === undefined ? [] : [{ from: core, holder: `the core (${core})` }]),
    { from: root, holder: `the project (${root})` },
  ]
  for (const { from, holder } of before) {
    for (const name of SHARED_MODULES) {
      const path = yield* packageFolder(from, name)
      if (path === undefined) continue
      const twice = hold(name, path, holder)
      if (twice !== undefined) return yield* twice
    }
  }

  const realRoot = yield* real(root)
  for (const plugin of plugins) {
    // `sourceAt` took the plugin's entries from this file already: one it could read, or none,
    // and a folder with none declares nothing.
    const json = yield* fs.readFileString(join(plugin.directory, "package.json")).pipe(
      Effect.flatMap((text) => Effect.try((): unknown => JSON.parse(text))),
      Effect.orElseSucceed((): unknown => undefined),
    )
    const declared = declaredBy(json)
    const optional = optionalPeersOf(json)
    const holder = `the plugin "${plugin.id}"`
    // Node resolves what a file imports from where the file really is, links followed.
    const folder = yield* real(plugin.directory)
    for (const name of SHARED_MODULES) {
      const range = declared.get(name)
      if (range === undefined) continue
      const path = yield* packageFolder(folder, name)
      if (path === undefined) {
        if (optional.has(name)) continue
        const fix = yield* howToInstall({
          root,
          realRoot,
          directory: plugin.directory,
          folder,
          json,
          name,
          range,
        })
        return yield* new ProjectRefused({
          root,
          problem: "module-missing",
          reason: `The plugin "${plugin.id}" (${plugin.directory}) declares "${name}", which is not installed where it looks for it: in no node_modules from ${folder} up. ${fix}`,
        })
      }
      const twice = hold(name, path, holder)
      if (twice !== undefined) return yield* twice
    }
  }
})

/** The text an entry is named by in a message: its name or folder, as the config wrote it. */
const nameOf = (entry: PluginEntry): string => (typeof entry === "string" ? entry : entry[0])

/**
 * The project whose folder is `folder`, its root. It imports `<root>/daive.config.ts` as Node runs
 * it (a project is never under `node_modules`, so its TypeScript is stripped), decodes what it
 * exports, and reads each plugin it lists: a path is that folder, a name the installed package
 * Node would find from the root, and the options of a pair are carried on its source. Whatever
 * cannot be resolved refuses the project with what to fix: no config, a key the config does not
 * have, an entry that is no name, folder or pair, an entry that is nothing, a folder that is no
 * plugin, two entries under one id, a plugin whose manifest needs one the config does not list
 * (one it only `uses` is left off), a shared module missing or installed twice (`SHARED_MODULES`).
 */
export const loadProject = Effect.fn("project.Project.loadProject")(function* (
  folder: string,
): Effect.fn.Return<ProjectDescriptor, ProjectRefused, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem
  const root = resolve(folder)
  const file = join(root, PROJECT_CONFIG_FILE)
  const refused = (problem: ProjectProblem, reason: string) =>
    new ProjectRefused({ root, problem, reason })

  if (!(yield* Effect.orElseSucceed(fs.exists(file), () => false))) {
    return yield* refused(
      "no-config",
      `${root} holds no ${PROJECT_CONFIG_FILE}: it is not a Daive project. Name the folder of a project, or write its ${PROJECT_CONFIG_FILE} there.`,
    )
  }
  const module = yield* Effect.tryPromise({
    try: (): Promise<{ readonly default?: unknown }> => import(pathToFileURL(file).href),
    catch: (cause) => refused("config", `${file} cannot be loaded: ${said(cause)}`),
  })
  const config = yield* decodeProjectConfig(module.default).pipe(
    Effect.mapError((error) =>
      refused(
        "config",
        `${file} ${configProblem(module.default, error.message.replace(/\s*\n\s*/g, " "))}. A config has two keys and no other: "name", a string, and "plugins", a list of package names, of folders, and of pairs of one of those and its options.`,
      ),
    ),
  )

  /** Each plugin with the entry it was listed by, to name it as the config does. */
  const listed: Array<{ readonly entry: string; readonly source: PluginSource }> = []
  for (const written of config.plugins) {
    const entry = nameOf(written)
    const options = typeof written === "string" ? {} : written[1]
    const local = isPath(entry)
    const directory = local ? resolve(root, entry) : yield* packageFolder(root, entry)
    if (directory === undefined) {
      return yield* refused(
        "entry",
        `${file} lists the plugin "${entry}", which is not installed: no node_modules/${entry}/package.json from ${root} up. Add "${entry}" to the "dependencies" of ${join(root, "package.json")} and install, or take it off "plugins".`,
      )
    }
    const isFolder = yield* fs.stat(directory).pipe(
      Effect.map((info) => info.type === "Directory"),
      Effect.orElseSucceed(() => false),
    )
    if (!isFolder) {
      return yield* refused(
        "entry",
        `${file} lists the plugin "${entry}", but ${directory} is not a folder. A path is relative to ${root}: correct it, or take it off "plugins".`,
      )
    }
    const source = yield* sourceAt(directory, local ? "local" : "package", options).pipe(
      Effect.mapError((error) =>
        refused("plugin", `${file} lists "${entry}", which is refused. ${error.message}`),
      ),
    )
    listed.push({ entry, source })
  }
  const plugins = listed.map(({ source }) => source)
  const entryOf = (directory: string) =>
    listed.find(({ source }) => source.directory === directory)?.entry
  const entryAfter = (directory: string) =>
    listed.findLast(({ source }) => source.directory === directory)?.entry

  yield* distinctSources(plugins).pipe(
    Effect.mapError(({ id, directories: [first, second] }) =>
      refused(
        "duplicate-id",
        `${file} lists two plugins of one id, "${id}": "${entryOf(first)}" (${first}) and "${entryAfter(second)}" (${second}). A plugin's id is its own: keep one of them.`,
      ),
    ),
  )
  for (const { entry, source } of listed) {
    const missing = (source.manifest.dependencies ?? []).find(
      (id) => !plugins.some((plugin) => plugin.id === id),
    )
    if (missing !== undefined) {
      return yield* refused(
        "dependency",
        `The plugin "${source.id}" ("${entry}") needs the plugin "${missing}", which ${file} does not list: add the package or the folder of "${missing}" to "plugins".`,
      )
    }
  }
  yield* oneCopyOfEach(root, plugins)

  return { root, name: config.name, plugins }
})
