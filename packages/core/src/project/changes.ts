import { isAbsolute, join, relative, sep } from "node:path"

/**
 * What a change of a file means for a server that `daive` watches: nothing, a plugin to load
 * again, or a server to start again. Pure: the command reads it to act, and the server will read
 * it to answer. A table, so that both say the same of a path.
 */

/** A plugin of the project that is someone's sources, as the table reads it. */
export interface LocalPlugin {
  readonly id: string
  /** Its folder, a real path (`realpathSync`): Node resolves modules to real paths. */
  readonly directory: string
  /** Whether it has a server side (`PluginSource.entries.server`). */
  readonly server: boolean
}

export type Change =
  /** Vite's, or no process reads it now. */
  | { readonly _tag: "None" }
  /** `file` is from the plugin's folder. */
  | { readonly _tag: "Reload"; readonly plugin: string; readonly file: string }
  /** `why` ends the line the terminal says: "The server starts again: <why>." */
  | { readonly _tag: "Restart"; readonly why: string }

const NONE: Change = { _tag: "None" }

/**
 * Whether a change of `file` (a path inside a watched folder) may change what a server runs: a
 * source, outside what only the browser loads, the tests, what is built and what is installed.
 * A hidden file or folder never is: the run files the command writes in the project
 * (`.daive-sandbox.json`, `.daive-dev.json`) would otherwise start the server again at once.
 */
export const isServerSource = (file: string): boolean => {
  const path = file.replaceAll("\\", "/")
  if (!/\.(ts|json|ya?ml)$/.test(path)) return false
  if (/(^|\/)\./.test(path)) return false
  if (/(^|\/)(node_modules|web|test|dist)\//.test(path)) return false
  return !/\.test\.tsx?$/.test(path)
}

/** The plugin whose folder holds `path` (the innermost one), with `path` from that folder. */
const pluginOf = (
  path: string,
  plugins: ReadonlyArray<LocalPlugin>,
): { readonly plugin: LocalPlugin; readonly inside: string } | null => {
  let found: { readonly plugin: LocalPlugin; readonly inside: string } | null = null
  for (const plugin of plugins) {
    const inside = relative(plugin.directory, path)
    if (inside === "" || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside))
      continue
    if (found === null || plugin.directory.length > found.plugin.directory.length) {
      found = { plugin, inside: inside.split(sep).join("/") }
    }
  }
  return found
}

const startsIn = (path: string, folder: string): boolean => path.startsWith(`${folder}/`)

/**
 * What a change of `file` is, `file` as `fs.watch` gives it, relative to the watched `folder`
 * (a real path). In `sandbox`, the fakes of a plugin are mounted at start and import its shared
 * code, so those restart; in `dev` they run nowhere.
 */
export const changeOf = (
  folder: string,
  file: string,
  plugins: ReadonlyArray<LocalPlugin>,
  mode: "dev" | "sandbox",
): Change => {
  if (!isServerSource(file)) return NONE
  const path = join(folder, file)
  const found = pluginOf(path, plugins)
  if (found === null) return { _tag: "Restart", why: `${path} changed` }
  const { plugin, inside } = found
  const restart: Change = { _tag: "Restart", why: `${path} changed` }
  // Read once, when the server starts.
  if (inside === "daive-plugin.json" || inside === "package.json") return restart
  // Node reads none of them.
  if (/(^|\/)tsconfig[^/]*\.json$/.test(inside)) return NONE
  // Each process it starts reads its file again.
  if (startsIn(inside, "src/runtime")) return NONE
  if (startsIn(inside, "src/sandbox")) return mode === "sandbox" ? restart : NONE
  if (mode === "sandbox" && startsIn(inside, "src/shared")) return restart
  if (!plugin.server) {
    // It just gained a server side, whose entries are read when the server starts.
    return startsIn(inside, "src/server") ? restart : NONE
  }
  return { _tag: "Reload", plugin: plugin.id, file: inside }
}

export type Batch =
  | { readonly _tag: "None" }
  | {
      readonly _tag: "Reload"
      readonly plugins: ReadonlyArray<{
        readonly id: string
        readonly files: ReadonlyArray<string>
      }>
    }
  | { readonly _tag: "Restart"; readonly why: string }

/**
 * What a run of changes seen together is: one `Restart` makes it a restart (the first one's why);
 * the reloads are grouped by plugin, in the order seen, their files without repeats.
 */
export const batchOf = (changes: ReadonlyArray<Change>): Batch => {
  const reloads = new Map<string, Array<string>>()
  for (const change of changes) {
    if (change._tag === "Restart") return change
    if (change._tag === "Reload") {
      const files = reloads.get(change.plugin) ?? []
      if (!files.includes(change.file)) files.push(change.file)
      reloads.set(change.plugin, files)
    }
  }
  if (reloads.size === 0) return { _tag: "None" }
  return {
    _tag: "Reload",
    plugins: [...reloads].map(([id, files]) => ({ id, files })),
  }
}
