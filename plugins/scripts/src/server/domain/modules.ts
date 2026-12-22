import type { Value } from "@daive/sdk/contracts"
import { CORE_SCRIPT_MODULE, SCRIPT_MODULE_PREFIX } from "../../shared/script.ts"

/**
 * How a script imports Daive's modules (`daive:core`, `daive:actions`, `daive:<plugin>`), and how
 * what it loads is held to what was approved: Node is started with `--import` on a file of the
 * execution's temporary folder that installs the loader's hooks (`node:module`'s `registerHooks`,
 * in the script's own thread, so that `import` and `require` both go through them). The two files
 * are written there for each execution, from the modules of the moment and the files approved.
 *
 * The loader:
 * - maps each `daive:<id>` to its file, an unknown one refused with the known ones;
 * - loads a file of the script's folder only when it is one of the files approved, with the content
 *   approved: it reads the bytes, checks their SHA-256, and hands those very bytes to Node, so that
 *   a file changed after Daive checked the script is refused, not run;
 * - refuses a module of the folder that imports a file outside it by a path (`./`, `../`, `/`, a
 *   `file:` URL), or by a name that does not lead into a `node_modules` folder (a package's
 *   `exports` or `imports` pointing back at the project's sources). Node's own modules, Daive's and
 *   the packages Node finds in a `node_modules` above the folder (the project's) are not the
 *   folder's: an approval does not cover them;
 * - finds a module of the folder's names (a package) as from the folder's place in the project
 *   (`packagesFrom`): a copy of the folder kept elsewhere (a test, under Daive's home) finds the
 *   project's packages as the script does in `scripts/<name>/`. A path still leads from where the
 *   module is: a relative import stays in the copy.
 *
 * What a module outside the folder imports (a package's own files, Daive's runtime) is its own.
 * It is no barrier against a script written to escape it (it can read a file and evaluate it):
 * it keeps an honest script from running code nobody approved.
 */

/** The file `--import` loads: it installs the loader. */
export const HOOKS_FILE = "daive-hooks.mjs"

/** The loader's hooks, which the hooks file installs. */
export const LOADER_FILE = "daive-loader.mjs"

/** What starts the id of a module of Daive's own that no script imports: no plugin's id may. */
const INTERNAL = "@"

/** What the loader is given for one execution. */
export interface LoaderData {
  /** Each module of `daive:<id>`, as a `file:` URL, by id. */
  readonly modules: Readonly<Record<string, string>>
  /** The script's folder, its real path (links resolved), with no final `/`. */
  readonly folder: string
  /** The SHA-256 of each file of the folder approved, in hex, by its `/`-separated path from it. */
  readonly files: Readonly<Record<string, string>>
  /**
   * Where the folder's modules find packages from, with no final `/`: the folder itself, or the
   * place in the project of the script it is a copy of (which need not exist).
   */
  readonly packagesFrom: string
}

/** The loader: plain JavaScript, Node's own modules only. */
export const LOADER_SOURCE = `// Written by Daive for one execution of a script: resolves daive:<id>, and loads from the
// script's folder only the files approved, as they were approved.
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"

const PREFIX = ${JSON.stringify(SCRIPT_MODULE_PREFIX)}
const INTERNAL = ${JSON.stringify(INTERNAL)}

const refusal = (message, code) => {
  const error = new Error(message)
  error.code = code
  return error
}

const pathOf = (url) => (url.startsWith("file:") ? fileURLToPath(url) : null)

/** A specifier that names a place: relative, absolute, or a URL (file:, data:). */
const isPlace = (specifier) =>
  specifier.startsWith("./") ||
  specifier.startsWith("../") ||
  specifier === "." ||
  specifier === ".." ||
  specifier.startsWith("/") ||
  /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(specifier)

export const install = ({ modules, folder, files, packagesFrom }) => {
  const inside = (path) => path !== null && path.startsWith(folder + "/")
  const fromFolder = (path) => path.slice(folder.length + 1)
  const approved = (file) => (Object.hasOwn(files, file) ? files[file] : undefined)

  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith(PREFIX)) {
        const url = modules[specifier.slice(PREFIX.length)]
        if (url === undefined) {
          const known = Object.keys(modules)
            .filter((id) => !id.startsWith(INTERNAL))
            .map((id) => PREFIX + id)
            .join(", ")
          throw refusal(
            "Daive gives no module " + specifier + " (is its plugin in the project?). Modules: " + known + ".",
            "ERR_MODULE_NOT_FOUND",
          )
        }
        return { url, shortCircuit: true }
      }
      const parent = context.parentURL === undefined ? null : pathOf(context.parentURL)
      // A name is found as from the script's place in the project; a path from where it is.
      const from =
        inside(parent) && !isPlace(specifier) && packagesFrom !== folder
          ? { ...context, parentURL: pathToFileURL(packagesFrom + "/" + fromFolder(parent)).href }
          : context
      const resolved = next(specifier, from)
      const target = pathOf(resolved.url)
      if (target === null || inside(target) || !inside(parent)) return resolved
      if (!isPlace(specifier) && target.split("/").includes("node_modules")) return resolved
      throw refusal(
        fromFolder(parent) + " imports " + JSON.stringify(specifier) + " (" + target + "), outside the script's folder. " +
          "A script runs its own folder's files and the project's packages only: move that file into the folder.",
        "ERR_DAIVE_OUTSIDE_FOLDER",
      )
    },
    load(url, context, next) {
      const path = pathOf(url)
      if (!inside(path)) return next(url, context)
      const file = fromFolder(path)
      const hash = approved(file)
      let bytes = null
      try {
        bytes = readFileSync(path)
      } catch {}
      if (hash === undefined || bytes === null || createHash("sha256").update(bytes).digest("hex") !== hash) {
        throw refusal(
          file + " is not as approved: the script's folder changed after Daive checked it. Launch it again.",
          "ERR_DAIVE_NOT_APPROVED",
        )
      }
      return { ...next(url, context), source: bytes }
    },
  })
}
`

/** The hooks file, given what the loader needs (`LoaderData`). */
export const hooksSourceOf = (data: LoaderData): string =>
  `// Written by Daive for one execution of a script: installs the loader's hooks.
import { install } from "./${LOADER_FILE}"

install(${JSON.stringify(data)})
`

/** The id of the runtime module the functions of a generated `daive:<plugin>` call. */
export const FUNCTIONS_MODULE = `${INTERNAL}functions`

/**
 * The URL of each module of the runtime a script's process imports by id (`src/runtime/core.ts` and
 * `functions.ts`), found from the URL of the file that asks (`src/server/application/*.ts`), two
 * folders down from `src`, under that file's own extension: `.ts` in a checkout, where Node strips
 * the types, `.js` in a package, where the build mirrors `src` into `dist`. The server never
 * imports them: Node loads them in the script's process.
 */
export const runtimeModulesOf = (askerUrl: string): Readonly<Record<string, string>> => {
  const { pathname } = new URL(askerUrl)
  const extension = /\.[cm]?[jt]s$/.exec(pathname)?.[0] ?? ".js"
  const urlOf = (name: string) => new URL(`../../runtime/${name}${extension}`, askerUrl).href
  return { [CORE_SCRIPT_MODULE]: urlOf("core"), [FUNCTIONS_MODULE]: urlOf("functions") }
}

/**
 * The modules of one execution, by id: those given (`actions`, each plugin's, as files), then the
 * `runtime`'s, which nothing given replaces.
 */
export const modulesOf = (
  runtime: Readonly<Record<string, string>>,
  given: Readonly<Record<string, string>>,
  urlOfFile: (file: string) => string,
): Readonly<Record<string, string>> => ({
  ...Object.fromEntries(Object.entries(given).map(([id, file]) => [id, urlOfFile(file)])),
  ...runtime,
})

/** The `daive:variables` of one execution, in its temporary folder. */
export const VARIABLES_FILE = "daive-variables.mjs"

/**
 * The source of `daive:variables` for one execution: `variables` and no other, each a constant
 * nothing can change, whatever its depth.
 */
export const variablesProgramOf = (
  variables: ReadonlyArray<{ readonly name: string; readonly value: Value }>,
): string =>
  `// Written by Daive for one execution: the variables its code imports, as they were at its start.
const constant = (value) => {
  if (typeof value === "object" && value !== null) Object.values(value).forEach(constant)
  return Object.freeze(value)
}
${variables
  .map(
    ({ name, value }) =>
      `export const ${name} = constant(JSON.parse(${JSON.stringify(JSON.stringify(value))}))\n`,
  )
  .join("")}export {}
`
