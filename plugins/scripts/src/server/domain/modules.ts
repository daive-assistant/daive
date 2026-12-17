import { CORE_SCRIPT_MODULE, SCRIPT_MODULE_PREFIX } from "../../shared/script.ts"

/**
 * How a script imports Daive's modules (`daive:core`, `daive:actions`, `daive:<plugin>`): Node is
 * started with `--import` on a file of the execution's temporary folder that registers a resolve
 * hook (`node:module`'s `register`), which maps each `daive:<id>` to its file. The two files are
 * written there for each execution, from the modules of the moment.
 */

/** The file `--import` loads: it registers the loader. */
export const HOOKS_FILE = "daive-hooks.mjs"

/** The loader the hooks register, in its own thread. */
export const LOADER_FILE = "daive-loader.mjs"

/** The loader: `daive:<id>` to its module, an unknown one refused with the known ones. */
export const LOADER_SOURCE = `// Written by Daive for one execution of a script: resolves daive:<id>.
const PREFIX = ${JSON.stringify(SCRIPT_MODULE_PREFIX)}
let modules = {}

export const initialize = (data) => {
  modules = data?.modules ?? {}
}

export const resolve = (specifier, context, next) => {
  if (!specifier.startsWith(PREFIX)) return next(specifier, context)
  const url = modules[specifier.slice(PREFIX.length)]
  if (url === undefined) {
    const known = Object.keys(modules).map((id) => PREFIX + id).join(", ") || "none"
    const error = new Error(
      "Daive gives no module " + specifier + " (is its plugin in the project?). Modules: " + known + ".",
    )
    error.code = "ERR_MODULE_NOT_FOUND"
    throw error
  }
  return { url, shortCircuit: true }
}
`

/** The hooks file, given each module as a `file:` URL, by id. */
export const hooksSourceOf = (modules: Readonly<Record<string, string>>): string =>
  `// Written by Daive for one execution of a script: registers the resolver of daive:<id>.
import { register } from "node:module"

register(new URL("./${LOADER_FILE}", import.meta.url), {
  data: { modules: ${JSON.stringify(modules)} },
})
`

/**
 * The URL of the runtime's `daive:core` (`src/runtime/core.ts`), found from the URL of the file
 * that asks (`src/server/application/ScriptRunner.ts`), two folders down from `src`, under that
 * file's own extension: `.ts` in a checkout, where Node strips the types, `.js` in a package, where
 * the build mirrors `src` into `dist`. The server never imports it: Node loads it in the script's
 * process.
 */
export const coreModuleUrlOf = (askerUrl: string): string => {
  const { pathname } = new URL(askerUrl)
  const extension = /\.[cm]?[jt]s$/.exec(pathname)?.[0] ?? ".js"
  return new URL(`../../runtime/core${extension}`, askerUrl).href
}

/**
 * The modules of one execution, by id: those given (`actions`, each plugin's, as files), then
 * `core`, which nothing given replaces.
 */
export const modulesOf = (
  coreUrl: string,
  given: Readonly<Record<string, string>>,
  urlOfFile: (file: string) => string,
): Readonly<Record<string, string>> => ({
  ...Object.fromEntries(Object.entries(given).map(([id, file]) => [id, urlOfFile(file)])),
  [CORE_SCRIPT_MODULE]: coreUrl,
})
