/** The shape of the repository the rules need: which plugins exist and what they declare. */

import { exists, foldersIn, readRepoFile } from "./scan.ts"

/** What a rule may ask of the repository. Tests give a made-up one to try a rule on a made-up tree. */
export interface World {
  /** Whether a path of the repository exists (a rule over one that does not fails: `idle.ts`). */
  readonly exists: (path: string) => boolean
  /** The plugin ids a plugin declares in the `dependencies` and `uses` of its manifest. */
  readonly pluginDependencies: (id: string) => ReadonlyArray<string>
  /** The package names a folder's `package.json` lists, of any kind. */
  readonly packageDependencies: (folder: string) => ReadonlySet<string>
}

/**
 * The globs of the `packages` list of a `pnpm-workspace.yaml`, in order, without `./`. A glob that
 * leaves packages out (`!…`) is not one.
 */
export const workspaceGlobsOf = (yaml: string): ReadonlyArray<string> => {
  const globs: string[] = []
  let listed = false
  for (const line of yaml.split("\n")) {
    if (/^packages:\s*(?:#.*)?$/.test(line)) listed = true
    else if (listed) {
      const glob = /^\s*-\s*["']?([^"'#\s]+)["']?\s*(?:#.*)?$/.exec(line)?.[1]
      if (glob !== undefined) {
        if (!glob.startsWith("!")) globs.push(glob.replace(/^\.\//, ""))
      }
      // The list ends at the first line that is neither one of its items, a comment nor blank.
      else if (!/^\s*(?:#.*)?$/.test(line)) listed = false
    }
  }
  return globs
}

/**
 * The tops a `pnpm-workspace.yaml` gives its packages: the first folder of each glob of its
 * `packages` list (`packages/*` is `packages`), once each, sorted. A glob that leaves packages out
 * (`!…`) adds no place where one may be.
 */
export const workspaceTopsOf = (yaml: string): ReadonlyArray<string> =>
  [...new Set(workspaceGlobsOf(yaml).map((glob) => glob.split("/")[0] ?? glob))].toSorted()

/**
 * The folders of the workspace's packages: each glob of `pnpm-workspace.yaml` (a `*` is any
 * folder, `**` is not used) unfolded over the folders that are there and hold a `package.json`.
 */
export const workspacePackageFolders = (
  globs: ReadonlyArray<string> = workspaceGlobsOf(readRepoFile("pnpm-workspace.yaml")),
): ReadonlyArray<string> =>
  globs.flatMap((glob) =>
    glob
      .split("/")
      .reduce<ReadonlyArray<string>>(
        (folders, part) =>
          folders.flatMap((folder) => {
            const at = (name: string) => (folder === "" ? name : `${folder}/${name}`)
            return part === "*" ? foldersIn(folder).map(at) : [at(part)]
          }),
        [""],
      )
      .filter((folder) => exists(`${folder}/package.json`)),
  )

/**
 * The tops of this workspace (`packages`, `plugins`, `examples`, `website`): every folder a package may be in,
 * and so every folder that may hold sources a rule has to judge. A table that draws its folders
 * from a list of tops of its own answers for each of these (`topsJudged`, `idle.ts`).
 */
export const workspaceTops = (): ReadonlyArray<string> =>
  workspaceTopsOf(readRepoFile("pnpm-workspace.yaml"))

/**
 * The tops of the workspace that hold no folder yet, and why. A top named here that holds one
 * fails (`layout.test.ts`), as does a top that is not there and is not named.
 */
export const EMPTY_TOPS: Readonly<Record<string, string>> = {}

/** The file at the root of a plugin that describes it. */
export const MANIFEST_FILE = "daive-plugin.json"

/** Where a plugin of the repository lies: a plugin of its own, or a plugin of an example project. */
export const PLUGIN_PLACES = "{plugins/*,examples/*/plugins/*}"

/**
 * The folders of the plugins of the repository: the sub-folders of `plugins/` and of each
 * example's `plugins/` that hold a manifest.
 */
export const pluginFolders = (): ReadonlyArray<string> => [
  ...foldersIn("plugins").map((name) => `plugins/${name}`),
  ...foldersIn("examples").flatMap((example) =>
    foldersIn(`examples/${example}/plugins`).map((name) => `examples/${example}/plugins/${name}`),
  ),
]

/** The folders of `pluginFolders` that hold a manifest. */
export const pluginsWithManifest = (): ReadonlyArray<string> =>
  pluginFolders().filter((folder) => exists(`${folder}/${MANIFEST_FILE}`))

/** The name of a plugin's folder: its id, as its manifest must say (`plugins.test.ts`). */
export const folderName = (folder: string): string => folder.split("/").at(-1) ?? folder

/**
 * The plugin ids of the repository, as their manifests say them: what the core must never name
 * (`core-names.rules.ts`). A manifest that says no id gives its folder's name.
 */
export const pluginIds = (): ReadonlyArray<string> =>
  pluginsWithManifest().map((folder) => {
    const id = rawManifestOf(folder).id
    return typeof id === "string" ? id : folderName(folder)
  })

/** What a `daive-plugin.json` says, read without decoding (the schema is checked by `plugins.test.ts`). */
export interface RawManifest {
  readonly id?: unknown
  readonly dependencies?: unknown
  readonly uses?: unknown
  readonly actionKinds?: unknown
}

/** The manifest of the plugin in `folder` as plain data. */
export const rawManifestOf = (folder: string): RawManifest =>
  JSON.parse(readRepoFile(`${folder}/${MANIFEST_FILE}`)) as RawManifest

const strings = (value: unknown): ReadonlyArray<string> =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []

/** The action kinds a manifest declares (`actionKinds`). */
export const actionKindsOf = (manifest: RawManifest): ReadonlyArray<string> =>
  strings(manifest.actionKinds)

/** The plugins a manifest names, needed (`dependencies`) or used when they are on (`uses`). */
export const declaredOf = (manifest: RawManifest): ReadonlyArray<string> => [
  ...strings(manifest.dependencies),
  ...strings(manifest.uses),
]

/** The text of a folder's `package.json` as plain data, `undefined` if it has none. */
export const packageJsonOf = (folder: string): Record<string, unknown> | undefined => {
  const path = `${folder}/package.json`
  return exists(path) ? (JSON.parse(readRepoFile(path)) as Record<string, unknown>) : undefined
}

const DEPENDENCY_KEYS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
]

/** The names a `package.json` lists as dependencies of any kind. */
export const packageDependenciesOf = (folder: string): ReadonlySet<string> => {
  const json = packageJsonOf(folder) ?? {}
  return new Set(
    DEPENDENCY_KEYS.flatMap((key) => {
      const value = json[key]
      return typeof value === "object" && value !== null ? Object.keys(value) : []
    }),
  )
}

/** The repository as it is on disk. */
export const realWorld: World = {
  exists,
  pluginDependencies: (id) => {
    const folder = pluginsWithManifest().find((one) => folderName(one) === id)
    return folder === undefined ? [] : declaredOf(rawManifestOf(folder))
  },
  packageDependencies: packageDependenciesOf,
}
