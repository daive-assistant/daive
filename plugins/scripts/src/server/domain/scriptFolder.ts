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

/** The hidden file a save writes beside the one it replaces (`.script.ts.<n>.tmp`), then moves. */
const SAVE_TEMPORARY = /^\..+\.\d+\.tmp$/

/**
 * What a system or an editor leaves in a folder by itself, by name, at any depth. Nothing else:
 * any other file, hidden or not, may be one a script reads, and stays covered.
 */
const NOISE_NAMES: ReadonlySet<string> = new Set([
  // macOS's Finder, Windows' Explorer.
  ".DS_Store",
  "Thumbs.db",
  "desktop.ini",
  // VS Code's and JetBrains' settings of a folder.
  ".vscode",
  ".idea",
])
const NOISE_PATTERNS: ReadonlyArray<RegExp> = [
  // Vim's swap file: `.script.ts.swp`, `.swo`…
  /^\..+\.sw[a-p]$/,
  // A backup an editor keeps: `script.ts~`.
  /~$/,
  // Emacs's auto-save file and its lock: `#script.ts#`, `.#script.ts`.
  /^#.+#$/,
  /^\.#/,
]

/** Whether `name` is a file or folder a system or an editor leaves (`NOISE_NAMES`, `NOISE_PATTERNS`). */
export const isNoise = (name: string): boolean =>
  NOISE_NAMES.has(name) || NOISE_PATTERNS.some((pattern) => pattern.test(name))

/**
 * Whether a file or folder of that name, `atRoot` of a script's folder or below, counts in its
 * digest: every one, dot files included, but what nothing runs: a save's hidden temporary file
 * and the root's `tsconfig.json` (which tells the editors where Daive's types are), both Daive's
 * own, and what a system or an editor leaves there (`isNoise`), so that it never brings up the
 * card of a script that changed. None of them can be loaded: the loader takes only the files
 * approved.
 */
export const isDigested = (name: string, atRoot: boolean): boolean =>
  !SAVE_TEMPORARY.test(name) && !(atRoot && name === TSCONFIG_FILE) && !isNoise(name)

/** The folder of packages Node looks into first, from a module beside it. */
export const PACKAGES_FOLDER = "node_modules"

/**
 * The hash of an entry a script's folder may not hold, so that what runs is what was approved: a
 * link (to a file or a folder, which could lead anywhere) and a folder of packages (`node_modules`,
 * which Node would read before the project's). Either is an issue: the script does not run.
 */
export const FOREIGN_HASH = { link: "link", packages: "packages" } as const

/** The fingerprint of one file of a script's folder, by its path from the folder. */
export interface FileFingerprint {
  /** `/`-separated, from the folder: `script.ts`, `lib/format.ts`; a folder ends with `/`. */
  readonly path: string
  /** The SHA-256 of its content, in hex; or `FOREIGN_HASH`, `unread`, `deep`. */
  readonly hash: string
}

/** The entries of a folder, as fingerprinted, that keep it from running: its links, its packages. */
export const foreignEntriesOf = (
  fingerprints: ReadonlyArray<FileFingerprint>,
): { readonly links: ReadonlyArray<string>; readonly packages: ReadonlyArray<string> } => ({
  links: fingerprints.filter((one) => one.hash === FOREIGN_HASH.link).map((one) => one.path),
  packages: fingerprints.filter((one) => one.hash === FOREIGN_HASH.packages).map((one) => one.path),
})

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
