import { Schema } from "effect"
import { TSCONFIG_FILE } from "./script.ts"

/**
 * A script's folder as an approval reads it: which of its files count, the digest made of their
 * fingerprints, and the file the approvals are kept in. One implementation for the server and for
 * the sandbox entry, which seeds approvals the server must take for its own. Pure: the hash is
 * Node's (`createHash(DIGEST_HASH)`), which this side does not import, so each side hands it in.
 */

/** The hash of a file's content and of a folder's digest, as Node's `createHash` names it. */
export const DIGEST_HASH = "sha256"

/** `DIGEST_HASH` of `data`, in hex. */
export type Hasher = (data: string | Uint8Array) => string

/** The fingerprint of one file of a script's folder, by its path from the folder. */
export interface FileFingerprint {
  /** `/`-separated, from the folder: `script.ts`, `lib/format.ts`; a folder ends with `/`. */
  readonly path: string
  /** The hash of its content, in hex; or what it is when it is not read (`link`, `unread`…). */
  readonly hash: string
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

/** Whether the file at `path` (`/`-separated, from the folder) counts: each of its names does. */
export const isDigestedPath = (path: string): boolean =>
  path.split("/").every((name, index) => isDigested(name, index === 0))

/**
 * The order of a folder's fingerprints: by path, a folder's names before the next name of its
 * parent (`lib/a.ts` before `lib.ts`), as a walk that lists each folder sorted reads them.
 */
export const comparePaths = (a: string, b: string): number => {
  const left = a.split("/")
  const right = b.split("/")
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const l = left[index] ?? ""
    const r = right[index] ?? ""
    if (l !== r) return l < r ? -1 : 1
  }
  return left.length - right.length
}

/** The digest of a folder from its files' fingerprints: one file added, removed or changed, and it differs. */
export const digestOf = (fingerprints: ReadonlyArray<FileFingerprint>, hash: Hasher): string =>
  hash(fingerprints.map((one) => `${one.path}\0${one.hash}\n`).join(""))

/**
 * The fingerprints of a folder given as the text of each of its files, by path: those that count
 * (`isDigestedPath`), in the order of their paths. What a folder written from memory approves.
 */
export const fingerprintsOfTexts = (
  files: Readonly<Record<string, string>>,
  hash: Hasher,
): ReadonlyArray<FileFingerprint> =>
  Object.entries(files)
    .filter(([path]) => isDigestedPath(path))
    .toSorted(([a], [b]) => comparePaths(a, b))
    .map(([path, text]) => ({ path, hash: hash(text) }))

/** The file of the approvals, in the plugin's data folder: per machine, never in git. */
export const APPROVALS_FILE = "approvals.json"

/** The version of the approvals file this plugin reads and writes. */
export const APPROVALS_VERSION = 1

const Fingerprint = Schema.Struct({ path: Schema.String, hash: Schema.String })

/** One script as I approved it: its folder's digest, each file's fingerprint, and when. */
export const Approval = Schema.Struct({
  /** The digest of every file of its folder (`digestOf`): what would run. */
  digest: Schema.String,
  /** The fingerprint of each file then, to name the files that changed since. */
  files: Schema.Array(Fingerprint),
  /** Epoch milliseconds. */
  at: Schema.Number,
})
export type Approval = typeof Approval.Type

/** The approvals file: one approval per script, by name; the latest replaces the one before. */
export const ApprovalsFile = Schema.Struct({
  version: Schema.Literal(APPROVALS_VERSION),
  scripts: Schema.Record(Schema.String, Approval),
})
export type ApprovalsFile = typeof ApprovalsFile.Type

/** The approval of the folder read as `fingerprints`, at `at`. */
export const approvalOfFolder = (
  fingerprints: ReadonlyArray<FileFingerprint>,
  at: number,
  hash: Hasher,
): Approval => ({
  digest: digestOf(fingerprints, hash),
  files: fingerprints.map(({ path, hash }) => ({ path, hash })),
  at,
})
