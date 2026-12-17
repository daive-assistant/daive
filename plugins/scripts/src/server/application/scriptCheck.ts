import { stripTypeScriptTypes } from "node:module"
import { SCRIPT_MODULE_PREFIX } from "../../shared/script.ts"

/**
 * What can be told of a script's code without running it nor a checker of types, for the Author's
 * `check_script`: whether each TypeScript file parses as Node runs it (types stripped, erasable
 * syntax only), and which of Daive's modules it imports that this Daive does not give. Its errors
 * are English: a model reads them.
 */

/** The files of a folder Node strips the types of: what `syntaxProblem` reads. */
export const isTypeScriptPath = (path: string): boolean => /\.[cm]?ts$/.test(path)

/** The most of a parser's message a problem keeps. */
const MESSAGE_CHARACTERS = 500

/**
 * Why `code` does not run as Node runs a script's file (its types stripped, nothing transformed):
 * a syntax error, or a syntax that is not erasable (an enum, a namespace, a parameter property),
 * with its line when the parser tells it; `null` when it parses.
 */
export const syntaxProblem = (code: string): string | null => {
  try {
    stripTypeScriptTypes(code, { mode: "strip" })
    return null
  } catch (error) {
    if (!(error instanceof Error)) return String(error)
    // The parser's frame starts its stack: `<file>:<line>`, the line, a caret.
    const line = /^[^\n]*:(\d+)\n/.exec(error.stack ?? "")?.[1]
    const message = error.message.slice(0, MESSAGE_CHARACTERS)
    return line === undefined ? message : `line ${line}: ${message}`
  }
}

/** Every specifier of Daive's modules `code` imports (`daive:<id>`), once each, in order. */
export const daiveImportsOf = (code: string): ReadonlyArray<string> => {
  const found = code.matchAll(
    /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["'](daive:[^"']*)["']/g,
  )
  return [...new Set([...found].map((match) => match[1] ?? ""))]
}

/** Why the module `specifier` cannot be imported, given the ids of the modules Daive gives now. */
export const unknownModuleProblem = (
  specifier: string,
  known: ReadonlyArray<string>,
): string | null => {
  const id = specifier.slice(SCRIPT_MODULE_PREFIX.length)
  if (known.includes(id)) return null
  const listed = known
    .filter((one) => !one.startsWith("@"))
    .map((one) => `${SCRIPT_MODULE_PREFIX}${one}`)
    .join(", ")
  return `Daive gives no module ${specifier} (is its plugin in the project?). Modules: ${listed}.`
}

/** What `check_script` cannot tell, said with each answer. */
export const NOT_CHECKED =
  "Not checked: the types (whether a call matches a function's signature, whether a name it imports exists in a module), the packages it imports, and what it does when it runs. The person tests it from the editor before saving it."
