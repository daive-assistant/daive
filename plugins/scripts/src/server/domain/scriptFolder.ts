import { literal, type Text } from "@daive/sdk/contracts"
import { Exit, Predicate, Schema } from "effect"
import { ScriptMessages } from "../../messages.ts"
import { ScriptFile, TSCONFIG_FILE, TYPES_FOLDER } from "../../shared/script.ts"

/**
 * A script's folder as text: its `script.json` read and written with the person's own keys kept,
 * the committed `tsconfig.json` that points the editors at Daive's types, and which of its files
 * count in its digest. Pure.
 */

/** The keys `script.json` gives a meaning to; any other key is the person's and stays on save. */
const KNOWN_KEYS: ReadonlySet<string> = new Set(Object.keys(ScriptFile.fields))

/** The key of `script.json` that names its JSON schema, for the editors. */
export const SCHEMA_KEY = "$schema"

/** The schema a `script.json` names unless it names another: the one Daive writes in `.types`. */
export const SCRIPT_SCHEMA_REF = `../${TYPES_FOLDER}/script.schema.json`

const decodeFile = Schema.decodeUnknownExit(ScriptFile)
const encodeFile = Schema.encodeSync(ScriptFile)

/** `script.json` as read: decoded with the keys it holds, or why it cannot be. */
export type ReadFile =
  | {
      readonly _tag: "Read"
      readonly file: ScriptFile
      readonly raw: Readonly<Record<string, unknown>>
    }
  | { readonly _tag: "Unreadable"; readonly reason: Text }

/** Reads the text of a `script.json`. */
export const readScriptJson = (text: string): ReadFile => {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    // The parser's own words: technical detail, quoted as they are.
    return {
      _tag: "Unreadable",
      reason: literal(error instanceof Error ? error.message : String(error)),
    }
  }
  if (!Predicate.isObject(raw) || Array.isArray(raw)) {
    return { _tag: "Unreadable", reason: ScriptMessages.text("issue.fileNotObject") }
  }
  const decoded = decodeFile(raw)
  if (Exit.isFailure(decoded)) {
    const error = Exit.findErrorOption(decoded)
    const reason =
      error._tag === "Some"
        ? literal(error.value.message)
        : ScriptMessages.text("issue.fileNotScript")
    return { _tag: "Unreadable", reason }
  }
  return { _tag: "Read", file: decoded.value, raw: raw as Readonly<Record<string, unknown>> }
}

/**
 * The text of `script.json` for `file`: its schema first (`$schema`, Daive's unless `raw` names
 * another), its keys in the schema's order, then the keys of `raw` it does not know, kept as the
 * person wrote them; two spaces, a final newline.
 */
export const scriptJsonOf = (
  file: ScriptFile,
  raw: Readonly<Record<string, unknown>> = {},
): string => {
  const kept = Object.fromEntries(
    Object.entries(raw).filter(([key]) => !KNOWN_KEYS.has(key) && key !== SCHEMA_KEY),
  )
  const schema = typeof raw[SCHEMA_KEY] === "string" ? raw[SCHEMA_KEY] : SCRIPT_SCHEMA_REF
  return `${JSON.stringify({ [SCHEMA_KEY]: schema, ...encodeFile(file), ...kept }, null, 2)}\n`
}

/** Where a script's `tsconfig.json` points: its own file of `.types`. */
export const tsconfigExtendsOf = (name: string): string => `../${TYPES_FOLDER}/${name}.json`

/** A script's `tsconfig.json`: one line, committed, the same on every machine. */
export const scriptTsconfigOf = (name: string): string =>
  `${JSON.stringify({ extends: tsconfigExtendsOf(name) })}\n`

const POINTS_AT_TYPES = new RegExp(`^\\.\\./${TYPES_FOLDER.replace(".", "\\.")}/[^/]+\\.json$`)

/**
 * The `tsconfig.json` the script `name` should hold, given what it holds now (`null`: none), or
 * `null` to leave it as it is. A missing one is written; one that extends another script's file of
 * `.types` (the script was renamed) is pointed at its own, its other keys kept; anything else is the
 * person's and stays.
 */
export const tsconfigToWrite = (name: string, held: string | null): string | null => {
  if (held === null) return scriptTsconfigOf(name)
  let parsed: unknown
  try {
    parsed = JSON.parse(held)
  } catch {
    return null
  }
  if (!Predicate.isObject(parsed) || Array.isArray(parsed)) return null
  const found = (parsed as Readonly<Record<string, unknown>>).extends
  if (typeof found !== "string" || !POINTS_AT_TYPES.test(found)) return null
  if (found === tsconfigExtendsOf(name)) return null
  const next = {
    ...(parsed as Readonly<Record<string, unknown>>),
    extends: tsconfigExtendsOf(name),
  }
  return Object.keys(next).length === 1
    ? scriptTsconfigOf(name)
    : `${JSON.stringify(next, null, 2)}\n`
}

/**
 * Whether a file or folder of that name, `atRoot` of a script's folder or below, counts in its
 * digest: all of them but the dot entries (`.vscode/`, `.DS_Store`, a save's hidden temporary
 * file), `node_modules` and the root's `tsconfig.json`, which tells the editors where Daive's types
 * are and changes nothing of what runs.
 */
export const isDigested = (name: string, atRoot: boolean): boolean =>
  !name.startsWith(".") && name !== "node_modules" && !(atRoot && name === TSCONFIG_FILE)

/** The fingerprint of one file of a script's folder, by its path from the folder. */
export interface FileFingerprint {
  /** `/`-separated, from the folder: `script.ts`, `lib/format.ts`. */
  readonly path: string
  readonly hash: string
}

/**
 * The files that differ between two readings of a folder: changed, added or removed, by path, in
 * the order of their paths. What the confirm card of a changed script names.
 */
export const changedFiles = (
  before: ReadonlyArray<FileFingerprint>,
  after: ReadonlyArray<FileFingerprint>,
): ReadonlyArray<string> => {
  const was = new Map(before.map((one) => [one.path, one.hash]))
  const now = new Map(after.map((one) => [one.path, one.hash]))
  const paths = new Set([...was.keys(), ...now.keys()])
  return [...paths].filter((path) => was.get(path) !== now.get(path)).toSorted()
}
