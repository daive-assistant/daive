import { join, resolve } from "node:path"
import {
  decodeManifest,
  MANIFEST_FILE,
  PLUGIN_ENTRIES,
  type PluginManifest,
} from "@daive/sdk/contracts"
import { Data, Effect, FileSystem, Result } from "effect"

/**
 * The parts of a plugin that are code. Each is the subpath of that name in the `exports` of the
 * plugin's `package.json` (`./server`, `./web`, `./messages`, `./keeper`): the one list that says where a
 * plugin's files are, its sources in a checkout and what was compiled once the package is
 * installed.
 */
export const PLUGIN_ENTRY_NAMES = ["server", "web", "messages", "keeper"] as const

export type PluginEntryName = (typeof PLUGIN_ENTRY_NAMES)[number]

/** The parts a plugin has, each by a file: absolute and there in a `PluginSource`. */
export type PluginEntries = { readonly [Name in PluginEntryName]?: string }

/** How a plugin was named to the server: an installed package, or a folder. */
export type PluginOrigin = "package" | "local"

/**
 * A plugin this server may run, and where its files are. The server is handed a list of them and
 * every reader takes a plugin's folder from its source: none rebuilds it from a folder of plugins
 * and an id, so a plugin's folder may be named anything and lie anywhere.
 */
export interface PluginSource {
  /** The manifest's id: the one name the plugin goes by, whatever its folder is called. */
  readonly id: string
  /** The folder that holds its `daive-plugin.json`, absolute. */
  readonly directory: string
  /**
   * How it was named to the server: `package` by the name of an installed package, found in a
   * `node_modules`; `local` by its folder, written where it lies.
   */
  readonly origin: PluginOrigin
  /** The `name` of its `package.json`: `undefined` for a folder that has none, or none that says. */
  readonly packageName: string | undefined
  /** The `version` of its `package.json`, likewise. */
  readonly version: string | undefined
  readonly manifest: PluginManifest
  /**
   * The file of each part it has, absolute: every reader imports or looks for these, and none
   * rebuilds a path from the folder. A part with no file here is a part it does not have.
   */
  readonly entries: PluginEntries
  /**
   * The values of the plugin's settings the project fixes for the whole team (the second item of
   * a `[nameOrPath, options]` entry of its config), `{}` when it fixes none.
   */
  readonly options: Readonly<Record<string, unknown>>
}

/** A plugin whose `package.json` does not say where its parts are in a way Daive reads. */
export class PluginEntriesRefused extends Data.TaggedError("PluginEntriesRefused")<{
  readonly id: string
  readonly directory: string
  /** What is wrong, in English: it ends the sentence that names the plugin. */
  readonly reason: string
}> {
  override get message(): string {
    return `The plugin "${this.id}" (${this.directory}) is refused: ${this.reason}`
  }
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** A file of the package as `exports` name one: from its root (`./…`), never climbing out of it. */
const isPackageFile = (target: unknown): target is string =>
  typeof target === "string" && target.startsWith("./") && !target.split("/").includes("..")

/**
 * Where a package's `exports` say each part of a plugin is, as written there (`./src/…`,
 * `./dist/…`): a subpath's value is the file, or one object of conditions whose `default` (else
 * `import`) is. Anything else (an array of fallbacks, conditions inside conditions, `null`, a file
 * outside the package) fails with the subpath: Daive would otherwise guess which file Node means.
 * `exports` that name no subpath (one file, or the conditions of `.`) give no part.
 */
export const exportedEntries = (exported: unknown): Result.Result<PluginEntries, string> => {
  const targets: { [Name in PluginEntryName]?: string } = {}
  if (!isRecord(exported)) return Result.succeed(targets)
  for (const name of PLUGIN_ENTRY_NAMES) {
    const subpath = `./${name}`
    const value = exported[subpath]
    if (value === undefined) continue
    const target = isRecord(value) ? (value.default ?? value.import) : value
    if (!isPackageFile(target)) return Result.fail(subpath)
    targets[name] = target
  }
  return Result.succeed(targets)
}

/** The entries among `files` whose file exists. */
const present = Effect.fnUntraced(function* (files: PluginEntries) {
  const fs = yield* FileSystem.FileSystem
  const entries: { [Name in PluginEntryName]?: string } = {}
  for (const name of PLUGIN_ENTRY_NAMES) {
    const file = files[name]
    if (file === undefined) continue
    if (yield* Effect.orElseSucceed(fs.exists(file), () => false)) entries[name] = file
  }
  return entries as PluginEntries
})

/** A folder whose `daive-plugin.json` is not there, or is not a manifest. */
export class PluginManifestRefused extends Data.TaggedError("PluginManifestRefused")<{
  readonly directory: string
  /** Whether the folder holds no `daive-plugin.json` at all: it is then no plugin. */
  readonly missing: boolean
  /** What is wrong, in English, as the file system or the decoder said it. */
  readonly reason: string
}> {
  override get message(): string {
    return this.missing
      ? `${this.directory} holds no ${MANIFEST_FILE}: it is not a plugin.`
      : `The ${MANIFEST_FILE} of ${this.directory} is not a manifest: ${this.reason}`
  }
}

/**
 * The `package.json` of the plugin `id`, as plain data: `undefined` for a folder that has none (a
 * plugin written in place rather than a package). One that cannot be read refuses the plugin.
 */
const packageJsonOf = Effect.fnUntraced(function* (id: string, directory: string) {
  const fs = yield* FileSystem.FileSystem
  const file = join(directory, "package.json")
  if (!(yield* Effect.orElseSucceed(fs.exists(file), () => false))) return undefined
  const json = yield* fs.readFileString(file).pipe(
    Effect.flatMap((text) => Effect.try(() => JSON.parse(text) as unknown)),
    Effect.mapError(
      () =>
        new PluginEntriesRefused({
          id,
          directory,
          reason: "its package.json cannot be read as JSON.",
        }),
    ),
  )
  return isRecord(json) ? json : undefined
})

/** The entries of the plugin `id` whose `package.json` is `json` (`entriesOf`). */
const entriesIn = Effect.fnUntraced(function* (
  id: string,
  directory: string,
  json: Readonly<Record<string, unknown>> | undefined,
) {
  const at = (targets: PluginEntries) =>
    present(
      Object.fromEntries(
        Object.entries(targets).map(([name, target]) => [name, resolve(directory, target)]),
      ),
    )
  if (json === undefined || json.exports === undefined) {
    return yield* at({
      server: PLUGIN_ENTRIES.server,
      web: PLUGIN_ENTRIES.web,
      messages: PLUGIN_ENTRIES.messages,
      keeper: PLUGIN_ENTRIES.keeper,
    })
  }
  const exported = exportedEntries(json.exports)
  if (Result.isFailure(exported)) {
    return yield* new PluginEntriesRefused({
      id,
      directory,
      reason: `the "${exported.failure}" of its package.json's "exports" is neither a file of the package ("./…") nor one object of conditions whose "default" or "import" is one.`,
    })
  }
  return yield* at(exported.success)
})

/**
 * The entries of the plugin `id`, whose folder is `directory`: what the `exports` of its
 * `package.json` name (`exportedEntries`), each counted only if its file exists. A folder with no
 * `package.json`, or with one that has no `exports`, is a plugin written in place rather than a
 * package: its entries are where the convention puts them (`PLUGIN_ENTRIES`). A `package.json`
 * that cannot be read, or an entry `exports` gives in a form Daive does not read, refuses the plugin.
 */
export const entriesOf = Effect.fn("project.PluginSource.entriesOf")(function* (
  id: string,
  directory: string,
) {
  return yield* entriesIn(id, directory, yield* packageJsonOf(id, directory))
})

const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined

/**
 * The plugin whose folder is `directory`: its manifest decoded, the name and the version its
 * `package.json` gives, its entries (`entriesOf`), and the `options` the project fixes for it.
 * The one reader of a plugin's folder.
 */
export const sourceAt = Effect.fn("project.PluginSource.sourceAt")(function* (
  directory: string,
  origin: PluginOrigin,
  options: Readonly<Record<string, unknown>> = {},
) {
  const fs = yield* FileSystem.FileSystem
  const file = join(directory, MANIFEST_FILE)
  if (!(yield* Effect.orElseSucceed(fs.exists(file), () => false))) {
    return yield* new PluginManifestRefused({ directory, missing: true, reason: "no such file." })
  }
  const manifest = yield* fs.readFileString(file).pipe(
    Effect.flatMap(decodeManifest),
    Effect.mapError(
      (error) => new PluginManifestRefused({ directory, missing: false, reason: error.message }),
    ),
  )
  const json = yield* packageJsonOf(manifest.id, directory)
  const entries = yield* entriesIn(manifest.id, directory, json)
  const source: PluginSource = {
    id: manifest.id,
    directory,
    origin,
    packageName: textOf(json?.name),
    version: textOf(json?.version),
    manifest,
    entries,
    options,
  }
  return source
})

/**
 * The bridges the plugins of a project bring to the vault: the file of each one's `keeper` entry,
 * which the keeper alone imports.
 */
export const bridgesOf = (
  sources: ReadonlyArray<PluginSource>,
): ReadonlyArray<{ readonly plugin: string; readonly file: string }> =>
  sources.flatMap(({ id, entries }) =>
    entries.keeper === undefined ? [] : [{ plugin: id, file: entries.keeper }],
  )

/** Two folders under one id: which one an id means cannot be told, so nothing starts on them. */
export class DuplicatePluginId extends Data.TaggedError("DuplicatePluginId")<{
  readonly id: string
  /** The two folders, in the order they were listed. */
  readonly directories: readonly [string, string]
}> {
  override get message(): string {
    const [first, second] = this.directories
    return `Two plugins declare the id "${this.id}": ${first} and ${second}. A plugin's id is its own.`
  }
}

/** `sources` as they are, refused when two of them declare one id. */
export const distinctSources = (
  sources: ReadonlyArray<PluginSource>,
): Effect.Effect<ReadonlyArray<PluginSource>, DuplicatePluginId> => {
  const seen = new Map<string, string>()
  for (const { id, directory } of sources) {
    const first = seen.get(id)
    if (first !== undefined) {
      return Effect.fail(new DuplicatePluginId({ id, directories: [first, directory] }))
    }
    seen.set(id, directory)
  }
  return Effect.succeed(sources)
}
