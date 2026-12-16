/**
 * What every architecture test shares: reading the sources of the repository as text, and asking
 * them what they import, which string literals they hold and which calls they make.
 *
 * Nothing here executes a module. The reader is a small lexer, not a parser: it knows comments,
 * strings, template literals and regular expressions, which is enough to ask the questions the
 * rules ask without being fooled by a word in a comment or in a message.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { posix } from "node:path"
import { fileURLToPath } from "node:url"

/** The root of the repository (the folder that holds `pnpm-workspace.yaml`). */
export const ROOT = fileURLToPath(new URL("../..", import.meta.url))

/** A source file: its path from the root of the repository (with `/`) and its text. */
export interface Source {
  readonly path: string
  readonly text: string
}

/** Whether a path of the repository exists. */
export const exists = (path: string): boolean => existsSync(posix.join(ROOT, path))

/** Reads a file of the repository. */
export const readRepoFile = (path: string): string => readFileSync(posix.join(ROOT, path), "utf8")

/** The folders a scan never enters. */
const SKIPPED = new Set(["node_modules", "dist", "coverage", "test-results", "playwright-report"])

const SOURCE_FILE = /\.(?:ts|tsx|mts|cts)$/

const walk = (folder: string, wanted: RegExp = SOURCE_FILE): ReadonlyArray<string> => {
  const absolute = posix.join(ROOT, folder)
  if (!existsSync(absolute)) return []
  if (!statSync(absolute).isDirectory()) return wanted.test(folder) ? [folder] : []
  return readdirSync(absolute, { withFileTypes: true })
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = posix.join(folder, entry.name)
      if (entry.isDirectory()) {
        return SKIPPED.has(entry.name) || entry.name.startsWith(".") ? [] : walk(path, wanted)
      }
      return wanted.test(entry.name) ? [path] : []
    })
}

/**
 * The TypeScript sources under the given folders (paths from the root of the repository); a path
 * that names a source file is that one source. A folder that does not exist holds no source, and
 * nothing here says so: the rule that reads it does, by failing when it judged nothing (`idle.ts`).
 */
export const sourcesOf = (...folders: ReadonlyArray<string>): ReadonlyArray<Source> =>
  folders.flatMap((folder) => walk(folder)).map((path) => ({ path, text: readRepoFile(path) }))

/** The Markdown pages under a folder, read as the sources are: none if it does not exist. */
export const pagesOf = (folder: string): ReadonlyArray<Source> =>
  walk(folder, /\.md$/).map((path) => ({ path, text: readRepoFile(path) }))

/** The names of the sub-folders of a folder (empty if it does not exist). */
export const foldersIn = (folder: string): ReadonlyArray<string> => {
  const absolute = posix.join(ROOT, folder)
  if (!existsSync(absolute)) return []
  return readdirSync(absolute, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && !entry.name.startsWith(".") && !SKIPPED.has(entry.name),
    )
    .map((entry) => entry.name)
    .toSorted()
}

// ---------------------------------------------------------------------------------------------
// Lexer
// ---------------------------------------------------------------------------------------------

/** A string literal of a source. */
export interface Literal {
  readonly value: string
  readonly line: number
}

/**
 * A source read once: `code` is the text with comments blanked and every string literal replaced
 * by `"#<index>"` (the index in `literals`); lines are kept, so a position in `code` is a line of
 * the source. A template literal becomes its text parts joined with `+ (…) +` around its holes.
 */
export interface Lexed {
  readonly code: string
  readonly literals: ReadonlyArray<Literal>
}

const REGEX_AFTER_WORD = new Set([
  "return",
  "typeof",
  "case",
  "in",
  "of",
  "delete",
  "void",
  "throw",
  "new",
  "else",
  "do",
  "yield",
  "await",
])

export const lex = (text: string): Lexed => {
  const literals: Literal[] = []
  const n = text.length
  let out = ""
  let i = 0
  let line = 1

  const emit = (value: string, startLine: number, newlines: number) => {
    out += `"#${literals.length}"${"\n".repeat(newlines)}`
    literals.push({ value, line: startLine })
  }

  /** Whether a `/` at this point of the code starts a regular expression (not a division). */
  const startsRegex = (): boolean => {
    const before = out.trimEnd()
    if (before === "") return true
    const last = before.at(-1) ?? ""
    if (before.endsWith("=>")) return true
    if ("(,=:[!&|?{};+-*%~^".includes(last)) return true
    const word = /[A-Za-z_$][\w$]*$/.exec(before)?.[0]
    return word !== undefined && REGEX_AFTER_WORD.has(word)
  }

  /** The end (exclusive) of a regular expression starting at `from`, or -1 if it is not one. */
  const regexEnd = (from: number): number => {
    let j = from + 1
    let inClass = false
    while (j < n) {
      const c = text[j]
      if (c === "\n") return -1
      if (c === "\\") j += 2
      else if (c === "[" || c === "]") {
        inClass = c === "["
        j++
      } else if (c === "/" && !inClass) {
        j++
        while (j < n && /[a-z]/i.test(text[j] ?? "")) j++
        return j
      } else j++
    }
    return -1
  }

  const scanTemplate = () => {
    let value = ""
    let startLine = line
    let newlines = 0
    while (i < n) {
      const c = text[i]
      if (c === "\\") {
        const next = text[i + 1] ?? ""
        value += next
        if (next === "\n") {
          line++
          newlines++
        }
        i += 2
      } else if (c === "`") {
        i++
        emit(value, startLine, newlines)
        return
      } else if (c === "$" && text[i + 1] === "{") {
        i += 2
        emit(value, startLine, newlines)
        out += " + ("
        scanCode(true)
        out += ") + "
        value = ""
        startLine = line
        newlines = 0
      } else {
        if (c === "\n") {
          line++
          newlines++
        }
        value += c
        i++
      }
    }
    emit(value, startLine, newlines)
  }

  /** A quoted string at `i`, or `false` if the quote has no end on its line (a stray quote). */
  const scanQuoted = (quote: string): boolean => {
    let j = i + 1
    let value = ""
    while (j < n) {
      const c = text[j]
      if (c === "\n") return false
      if (c === "\\") {
        value += text[j + 1] ?? ""
        j += 2
      } else if (c === quote) {
        emit(value, line, 0)
        i = j + 1
        return true
      } else {
        value += c
        j++
      }
    }
    return false
  }

  const scanCode = (inHole: boolean) => {
    let depth = 0
    while (i < n) {
      const c = text[i] ?? ""
      const next = text[i + 1]
      if (c === "\n") {
        line++
        out += c
        i++
      } else if (c === "/" && next === "/") {
        while (i < n && text[i] !== "\n") i++
      } else if (c === "/" && next === "*") {
        const end = text.indexOf("*/", i + 2)
        const stop = end === -1 ? n : end + 2
        for (; i < stop; i++) {
          if (text[i] === "\n") {
            line++
            out += "\n"
          }
        }
        out += " "
      } else if (c === '"' || c === "'") {
        if (!scanQuoted(c)) {
          out += " "
          i++
        }
      } else if (c === "`") {
        i++
        scanTemplate()
      } else if (c === "/" && startsRegex()) {
        const end = regexEnd(i)
        if (end === -1) {
          out += c
          i++
        } else {
          out += "/_/"
          i = end
        }
      } else if (c === "{") {
        depth++
        out += c
        i++
      } else if (c === "}") {
        if (inHole && depth === 0) {
          i++
          return
        }
        depth--
        out += c
        i++
      } else {
        out += c
        i++
      }
    }
  }

  scanCode(false)
  return { code: out, literals }
}

const lineAt = (code: string, index: number): number => {
  let line = 1
  for (let i = 0; i < index; i++) if (code[i] === "\n") line++
  return line
}

/** The string literals of a source, in order. */
export const stringLiteralsOf = (text: string): ReadonlyArray<Literal> => lex(text).literals

/** The code of a source with comments and strings blanked: what to search for identifiers. */
export const codeOf = (text: string): string => lex(text).code

// ---------------------------------------------------------------------------------------------
// Imports
// ---------------------------------------------------------------------------------------------

/** How a module is named by a source. */
export type ImportKind =
  /** `import … from`, `export … from`, `import "x"`. */
  | "static"
  /** `import type … from`, `export type … from`. */
  | "type"
  /** `import("x")`. */
  | "dynamic"
  /** `require("x")`. */
  | "require"
  /** A pattern given to `import.meta.glob`. */
  | "glob"

export interface ImportRef {
  readonly specifier: string
  readonly kind: ImportKind
  readonly line: number
  /** The names the clause imports or re-exports, when it lists them (`{ a, b as c }` gives `a`, `b`). */
  readonly names: ReadonlyArray<string>
}

const STATIC = /\b(import|export)\b(?!\s*[.(])([^;"'`]*?)\bfrom\s*"#(\d+)"/g
const BARE = /\bimport\s*"#(\d+)"/g
const DYNAMIC = /\bimport\s*\(\s*"#(\d+)"/g
const REQUIRE = /\brequire\s*\(\s*"#(\d+)"/g
const GLOB = /\bimport\.meta\.glob\s*(?:<[^()]*>)?\s*\(\s*(\[[^\]]*\]|"#\d+")/g

const namesOf = (clause: string): ReadonlyArray<string> => {
  const braces = /\{([^}]*)\}/.exec(clause)?.[1]
  const listed =
    braces === undefined
      ? []
      : braces.split(",").flatMap((part) => {
          const name = part
            .trim()
            .replace(/^type\s+/, "")
            .split(/\s+as\s+/)[0]
            ?.trim()
          return name === undefined || name === "" ? [] : [name]
        })
  const head = clause.replace(/\{[^}]*\}/, "").replace(/^\s*type\b/, "")
  const defaultName = /^\s*([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(head)?.[1]
  const star = /\*\s*as\s+([A-Za-z_$][\w$]*)/.exec(head) !== null || /^\s*\*/.test(head)
  return [...(defaultName === undefined ? [] : [defaultName]), ...(star ? ["*"] : []), ...listed]
}

/** Every module a source names: static and dynamic imports, re-exports, `require`, globs. */
export const importsOf = (text: string): ReadonlyArray<ImportRef> => {
  const { code, literals } = lex(text)
  const refs: ImportRef[] = []
  const literal = (index: string) => literals[Number(index)]?.value ?? ""

  for (const match of code.matchAll(STATIC)) {
    const [, keyword, clause = "", index = "0"] = match
    const typed = /^\s*type\b/.test(clause) && !/^\s*type\s*(,|from\b)/.test(clause)
    refs.push({
      specifier: literal(index),
      kind: typed ? "type" : "static",
      line: lineAt(code, match.index),
      names: keyword === undefined ? [] : namesOf(clause),
    })
  }
  for (const match of code.matchAll(BARE)) {
    refs.push({
      specifier: literal(match[1] ?? "0"),
      kind: "static",
      line: lineAt(code, match.index),
      names: [],
    })
  }
  for (const [pattern, kind] of [
    [DYNAMIC, "dynamic"],
    [REQUIRE, "require"],
  ] as const) {
    for (const match of code.matchAll(pattern)) {
      refs.push({
        specifier: literal(match[1] ?? "0"),
        kind,
        line: lineAt(code, match.index),
        names: [],
      })
    }
  }
  for (const match of code.matchAll(GLOB)) {
    for (const index of (match[1] ?? "").matchAll(/"#(\d+)"/g)) {
      refs.push({
        specifier: literal(index[1] ?? "0"),
        kind: "glob",
        line: lineAt(code, match.index),
        names: [],
      })
    }
  }
  return refs.toSorted((a, b) => a.line - b.line)
}

// ---------------------------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------------------------

/**
 * A call found in a source: `args` is the code between the parentheses, `undefined` for a tagged
 * template; `strings` are the string literals in the arguments, in order.
 */
export interface Call {
  readonly line: number
  readonly args: string | undefined
  readonly strings: ReadonlyArray<string>
}

/**
 * The calls of a function whose name matches `callee` (a regular expression over the code, without
 * the opening parenthesis). A tagged template (`make\`ls\``) is a call with no arguments.
 */
export const callsOf = (text: string, callee: RegExp): ReadonlyArray<Call> => {
  const { code, literals } = lex(text)
  const pattern = new RegExp(
    callee.source,
    callee.flags.includes("g") ? callee.flags : `${callee.flags}g`,
  )
  const calls: Call[] = []
  for (const match of code.matchAll(pattern)) {
    let at = match.index + match[0].length
    while (/\s/.test(code[at] ?? "")) at++
    const line = lineAt(code, match.index)
    if (code[at] === "(") {
      let depth = 0
      let end = at
      for (; end < code.length; end++) {
        if (code[end] === "(") depth++
        else if (code[end] === ")" && --depth === 0) break
      }
      const args = code.slice(at + 1, end)
      const strings = [...args.matchAll(/"#(\d+)"/g)].map(
        (m) => literals[Number(m[1])]?.value ?? "",
      )
      calls.push({ line, args, strings })
    } else if (code.startsWith('"#', at)) {
      calls.push({ line, args: undefined, strings: [] })
    }
  }
  return calls
}

/**
 * The keys of the object literal assigned to or given as `name` (`name: { a: 1, "b.c": 2 }` or
 * `name = { … }`): the literal keys, and `undefined` for a key that is computed.
 */
export const objectKeysOf = (
  text: string,
  name: string,
): ReadonlyArray<ReadonlyArray<string | undefined>> => {
  const { code, literals } = lex(text)
  const found: Array<ReadonlyArray<string | undefined>> = []
  for (const match of code.matchAll(new RegExp(`\\b${name}\\b\\s*[:=]\\s*\\{`, "g"))) {
    const open = match.index + match[0].length - 1
    let depth = 0
    let end = open
    for (; end < code.length; end++) {
      if (code[end] === "{") depth++
      else if (code[end] === "}" && --depth === 0) break
    }
    // Keep the top level of the object only: what is nested deeper is not a key of it.
    let top = ""
    depth = 0
    for (const c of code.slice(open + 1, end)) {
      if (c === "{" || c === "(" || c === "[") {
        if (depth === 0) top += c
        depth++
      } else if (c === "}" || c === ")" || c === "]") {
        depth--
        if (depth === 0) top += c
      } else if (depth === 0) top += c
    }
    const keys: Array<string | undefined> = []
    for (const entry of top.split(",")) {
      const key = /^\s*(?:"#(\d+)"|([A-Za-z_$][\w$]*)|(\[))/.exec(entry)
      if (key === null) continue
      keys.push(
        key[1] !== undefined
          ? literals[Number(key[1])]?.value
          : key[3] !== undefined
            ? undefined
            : key[2],
      )
    }
    found.push(keys)
  }
  return found
}

// ---------------------------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------------------------

/** A text as a regular expression that matches exactly it. */
export const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")

/** The path a relative specifier of a file names, from the root of the repository. */
export const resolveRelative = (from: string, specifier: string): string =>
  posix.normalize(posix.join(posix.dirname(from), specifier))

/**
 * The package a path belongs to: `packages/<name>`, `plugins/<id>`, a project (`examples/<name>`),
 * a plugin of a project (`examples/<name>/plugins/<id>`), which is a package of its own, or the
 * project's site (`website`).
 */
export const packageOf = (path: string): string | undefined =>
  /^(?:examples\/[^/]+\/plugins\/[^/]+|(?:packages|plugins|examples)\/[^/]+|website(?=\/|$))/.exec(
    path,
  )?.[0]

/**
 * A glob as a regular expression: a double star crosses folders, a single star and `?` do not, a
 * double star followed by a slash also matches no folder at all, and `{a,b}` is either (not nested).
 */
export const globToRegExp = (glob: string): RegExp => {
  let source = ""
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] ?? ""
    if (c === "*" && glob[i + 1] === "*") {
      if (glob[i + 2] === "/") {
        source += "(?:.*/)?"
        i += 2
      } else {
        source += ".*"
        i += 1
      }
    } else if (c === "*") source += "[^/]*"
    else if (c === "?") source += "[^/]"
    else if (c === "{") source += "(?:"
    else if (c === "}") source += ")"
    else if (c === "," && source.lastIndexOf("(?:") > source.lastIndexOf(")")) source += "|"
    else source += escapeRegExp(c)
  }
  return new RegExp(`^${source}$`)
}

/** Whether a path matches a glob. */
export const matchesGlob = (path: string, glob: string): boolean => globToRegExp(glob).test(path)

/** The first cycle of a graph (node → the nodes it points to), as the nodes along it, or `undefined`. */
export const findCycle = (
  graph: ReadonlyMap<string, ReadonlySet<string>>,
): ReadonlyArray<string> | undefined => {
  const done = new Set<string>()
  const visit = (node: string, trail: ReadonlyArray<string>): ReadonlyArray<string> | undefined => {
    const at = trail.indexOf(node)
    if (at !== -1) return [...trail.slice(at), node]
    if (done.has(node)) return undefined
    for (const next of graph.get(node) ?? []) {
      const cycle = visit(next, [...trail, node])
      if (cycle !== undefined) return cycle
    }
    done.add(node)
    return undefined
  }
  for (const node of graph.keys()) {
    const cycle = visit(node, [])
    if (cycle !== undefined) return cycle
  }
  return undefined
}
