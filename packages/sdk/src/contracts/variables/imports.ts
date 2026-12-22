/** The module a script imports the variables of the project from, each by its name. */
export const VARIABLES_MODULE = "daive:variables"

/** What a program takes from `daive:variables`. */
export interface VariableImports {
  /** The variables it imports by name, each once. */
  readonly names: ReadonlyArray<string>
  /**
   * It imports the module another way (whole, or while it runs): Daive cannot tell which variables
   * it uses, so it does not run.
   */
  readonly otherwise: boolean
}

/** `code` without its comments, as far as an import needs: one with `//` in it stays whole. */
const withoutComments = (code: string): string =>
  code.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|\s)\/\/[^\n]*/g, "$1")

/** From an `import` or `export` to its `from "daive:variables"`, with nothing else between. */
const STATIC =
  /\b(?:import|export)\b((?:(?!\b(?:import|export)\b)[^"';])*?)\bfrom\s*["']daive:variables["']/g
const DYNAMIC = /\b(?:import|require)\s*\(\s*["'`]daive:variables["'`]/

/**
 * The variables the program `code` imports, read from its text. A program is given those alone
 * (`daive:variables` holds no other), so that what is missed here is missing there too: an import
 * this does not see fails, and never reads a variable nobody was told of.
 */
export const variableImportsOf = (code: string): VariableImports => {
  const read = withoutComments(code)
  const names = new Set<string>()
  let otherwise = DYNAMIC.test(read)
  for (const [, clause = ""] of read.matchAll(STATIC)) {
    const named = /^\s*(?:type\s*)?\{([^{}]*)\}\s*$/.exec(clause)
    if (named === null) {
      otherwise = true
      continue
    }
    for (const part of (named[1] ?? "").split(",")) {
      const name = /^\s*(?:type\s+)?([A-Za-z_$][\w$]*)/.exec(part)?.[1]
      if (name !== undefined) names.add(name)
    }
  }
  return { names: [...names], otherwise }
}

const REFERENCE = /\{\{\s*vars\.([A-Za-z_][A-Za-z0-9_]*)[^{}]*\}\}/g

/** The variables the references of `text` name (`{{ vars.backendDevs }}`), each once. */
export const variablesReferenced = (text: string): ReadonlyArray<string> => [
  ...new Set([...text.matchAll(REFERENCE)].map((match) => match[1] ?? "")),
]

/** The variable a placeholder's name stands for (`vars.backendDevs`); `null` for another name. */
export const variableOfRef = (ref: string): string | null =>
  /^vars\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(ref)?.[1] ?? null
