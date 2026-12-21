import { type CheckKind, readCommand, VOCABULARY_ONLY } from "@daive/sdk/contracts"

/**
 * What a project's `package.json` calls its checks, the pure part: which of its scripts run tests,
 * type checks, linters or builds. A script is read as text, never run.
 */

/** The kinds of each script of a project that checks something, by its name. */
export type CheckScripts = Readonly<Record<string, ReadonlyArray<CheckKind>>>

/** The largest `package.json` read (bytes). */
export const PACKAGE_FILE_AT_MOST = 64 * 1024
/** The most scripts looked at. */
const SCRIPTS_AT_MOST = 200

const ORDER: ReadonlyArray<CheckKind> = ["test", "typecheck", "lint", "build"]

const unionOf = (...all: ReadonlyArray<ReadonlyArray<CheckKind>>): ReadonlyArray<CheckKind> => {
  const kinds = new Set(all.flat())
  return ORDER.filter((kind) => kinds.has(kind))
}

/** The scripts of a `package.json`'s text: names and texts, `{}` when it does not read. */
export const scriptsOf = (text: string): Readonly<Record<string, string>> => {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return {}
  }
  if (typeof parsed !== "object" || parsed === null) return {}
  const { scripts } = parsed as { readonly scripts?: unknown }
  if (typeof scripts !== "object" || scripts === null || Array.isArray(scripts)) return {}
  const found: Record<string, string> = {}
  for (const [name, body] of Object.entries(scripts).slice(0, SCRIPTS_AT_MOST)) {
    if (typeof body === "string") found[name] = body
  }
  return found
}

/** What the name of a script alone says (`test:unit`, `lint`, `build`), as the vocabulary reads it. */
const kindsOfName = (name: string): ReadonlyArray<CheckKind> =>
  /^[\w:.-]+$/.test(name) ? readCommand(`pnpm run ${name}`, VOCABULARY_ONLY).checks : []

/**
 * The kinds of each script that checks something: its name, and its text. A script that runs
 * another is followed once (`"ci": "pnpm run check-all"` takes what `check-all` is). A script that
 * checks nothing is left out.
 */
export const checkScriptsOf = (scripts: Readonly<Record<string, string>>): CheckScripts => {
  const first: Record<string, ReadonlyArray<CheckKind>> = {}
  for (const [name, body] of Object.entries(scripts)) {
    const kinds = unionOf(kindsOfName(name), readCommand(body, VOCABULARY_ONLY).checks)
    if (kinds.length > 0) first[name] = kinds
  }
  const known = { scripts: first, extra: [] }
  const second: Record<string, ReadonlyArray<CheckKind>> = {}
  for (const [name, body] of Object.entries(scripts)) {
    const kinds = unionOf(first[name] ?? [], readCommand(body, known).checks)
    if (kinds.length > 0) second[name] = kinds
  }
  return second
}
