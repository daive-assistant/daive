import { dirname, relative, sep } from "node:path"

/** The module the web shell imports its plugins from: written by the build, never on the disk. */
export const PLUGINS_MODULE = "virtual:daive/plugins"

/**
 * The line of the shell's stylesheet the build replaces with one `@source` per folder whose
 * classes the app shows (the SDK's web pieces, each plugin that has a web side).
 */
export const SOURCES_MARK = "/* daive:sources */"

/** What the module is written from: a plugin's id and the files of its parts, absolute. */
export interface WebParts {
  readonly id: string
  readonly entries: { readonly web?: string; readonly messages?: string }
}

/**
 * The text of `virtual:daive/plugins`: a map from a plugin's id to its web side and its catalogs,
 * each an import the browser makes only when asked. A plugin with neither is not in it.
 */
export const pluginsModuleOf = (plugins: ReadonlyArray<WebParts>): string => {
  const rows = plugins.flatMap(({ id, entries }) => {
    const parts = (["web", "messages"] as const).flatMap((part) => {
      const file = entries[part]
      return file === undefined ? [] : [`${part}: () => import(${JSON.stringify(file)})`]
    })
    return parts.length === 0 ? [] : [`  [${JSON.stringify(id)}, { ${parts.join(", ")} }],`]
  })
  return `export const plugins = new Map([\n${rows.join("\n")}\n])\n`
}

/**
 * The other export of `virtual:daive/plugins`: the sandbox's Devtools, the default export of the
 * module `file`, loaded only when the shell mounts them; `null` in an interface built without.
 */
export const devtoolsExportOf = (file: string | undefined): string =>
  `export const devtools = ${file === undefined ? "null" : `() => import(${JSON.stringify(file)})`}\n`

/**
 * The stylesheet `css` of the file `from`, its mark replaced with one `@source` per folder, each
 * written from the file's own folder as Tailwind reads it. `undefined` when the mark is not there:
 * the classes of every plugin would be left out without a word.
 */
export const withSources = (
  css: string,
  from: string,
  folders: ReadonlyArray<string>,
): string | undefined => {
  if (!css.includes(SOURCES_MARK)) return undefined
  const lines = folders.map((folder) => {
    const path = relative(dirname(from), folder).split(sep).join("/")
    return `@source ${JSON.stringify(path === "" ? "." : path)};`
  })
  return css.replace(SOURCES_MARK, lines.join("\n"))
}

/**
 * The name of the file a plugin's part is built into, by the part's own file: `plugin-<id>` for
 * its web side, `plugin-<id>-messages` for its catalogs. What is built says which plugin each of
 * its files belongs to.
 */
export const chunkNames = (plugins: ReadonlyArray<WebParts>): ReadonlyMap<string, string> =>
  new Map(
    plugins.flatMap(({ id, entries }) => [
      ...(entries.web === undefined ? [] : [[entries.web, `plugin-${id}`] as const]),
      ...(entries.messages === undefined
        ? []
        : [[entries.messages, `plugin-${id}-messages`] as const]),
    ]),
  )

/**
 * The name of the file a chunk is built into, when it holds a plugin's part: the part it stands
 * for (`facade`), else the first one among its modules. A web side another plugin imports is no
 * chunk's own entry: it is still built into a file of its own, found by the module it holds.
 */
export const chunkNameOf = (
  names: ReadonlyMap<string, string>,
  chunk: { readonly facadeModuleId: string | null; readonly moduleIds: ReadonlyArray<string> },
): string | undefined => {
  const own = chunk.facadeModuleId === null ? undefined : names.get(chunk.facadeModuleId)
  if (own !== undefined) return own
  for (const id of chunk.moduleIds) {
    const name = names.get(id)
    if (name !== undefined) return name
  }
  return undefined
}

/**
 * Whether a module is someone else's library: under a `node_modules` and not a package of Daive's
 * (`@daive/…`, the core's or a plugin's), which is installed there too in a project and is no
 * less the app's own code. The last `node_modules` of the path says whose it is.
 */
export const isVendor = (id: string): boolean =>
  /node_modules[\\/](?!@daive[\\/])(?!.*node_modules[\\/])/.test(id)
