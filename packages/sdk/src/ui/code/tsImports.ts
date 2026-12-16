/**
 * Imports of a TypeScript file, as an editor adds one: `import { name } from "specifier"`, merged
 * into the import of that specifier already there, or written after the file's last import. Pure:
 * the editor applies the edit it returns.
 */

/** A change of a text: replace `length` characters at `offset` with `text`. */
export interface TextEdit {
  readonly offset: number
  readonly length: number
  readonly text: string
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** The named imports of `specifier` (`import { a, b } from "…"`), not type-only. */
const namedImportOf = (code: string, specifier: string) =>
  new RegExp(
    `^import\\s*\\{([^}]*)\\}\\s*from\\s*["']${escapeRegExp(specifier)}["'];?[^\\S\\n]*$`,
    "m",
  ).exec(code)

/** Every import statement, single or multi-line, at the top level (a line starting `import`). */
const IMPORT =
  /^import\s[\s\S]*?from\s*["'][^"']+["'];?[^\S\n]*$|^import\s*["'][^"']+["'];?[^\S\n]*$/gm

/** Whether `name` is already imported from `specifier` (named, or as a namespace). */
export const hasImport = (code: string, name: string, specifier: string): boolean => {
  const named = namedImportOf(code, specifier)
  if (named !== null) {
    const names = (named[1] ?? "").split(",").map((one) =>
      one
        .trim()
        .split(/\s+as\s+/)
        .pop(),
    )
    if (names.includes(name)) return true
  }
  return new RegExp(
    `^import\\s+(?:\\*\\s+as\\s+)?${escapeRegExp(name)}\\s+from\\s*["']${escapeRegExp(specifier)}["']`,
    "m",
  ).test(code)
}

/**
 * The edit that imports `name` from `specifier` into `code`, or `null` when it is already there:
 * into the braces of an import of the specifier (sorted as they were written, the name last), or
 * a new line after the last import, or at the top followed by a blank line.
 */
export const importEdit = (code: string, name: string, specifier: string): TextEdit | null => {
  if (hasImport(code, name, specifier)) return null
  const named = namedImportOf(code, specifier)
  if (named !== null) {
    const inside = named[1] ?? ""
    const start = named.index + named[0].indexOf("{") + 1
    const names = inside
      .split(",")
      .map((one) => one.trim())
      .filter((one) => one !== "")
    return { offset: start, length: inside.length, text: ` ${[...names, name].join(", ")} ` }
  }
  const line = `import { ${name} } from "${specifier}"\n`
  let last: RegExpExecArray | null = null
  for (const found of code.matchAll(IMPORT)) last = found as RegExpExecArray
  if (last === null) {
    return { offset: 0, length: 0, text: `${line}\n` }
  }
  const end = last.index + last[0].length
  // After the last import's line break.
  const at = code[end] === "\n" ? end + 1 : end
  return { offset: at, length: 0, text: code[end] === "\n" ? line : `\n${line}` }
}
