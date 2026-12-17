import { createHash } from "node:crypto"
import { Effect, type FileSystem, type Path } from "effect"
import {
  DIGEST_HASH,
  digestOf,
  type FileFingerprint,
  isDigested,
} from "../../shared/folderDigest.ts"
import { FOREIGN_HASH, PACKAGES_FOLDER } from "../domain/scriptFolder.ts"

/**
 * The reads the scripts' services make of the disk, each failing softly: a folder that is not
 * there is `false`, a file that cannot be read is `null`, a folder that cannot be listed is empty.
 */
export const folderFilesOf = (fs: FileSystem.FileSystem) => ({
  /** `true` when `dir` is a folder. */
  isFolder: (dir: string): Effect.Effect<boolean> =>
    fs.stat(dir).pipe(
      Effect.map((info) => info.type === "Directory"),
      Effect.orElseSucceed(() => false),
    ),
  /** `true` when `file` is a file (a link to one counts). */
  isFile: (file: string): Effect.Effect<boolean> =>
    fs.stat(file).pipe(
      Effect.map((info) => info.type === "File"),
      Effect.orElseSucceed(() => false),
    ),
  /** The text of `file`; `null` when it cannot be read. */
  readText: (file: string): Effect.Effect<string | null> =>
    fs.readFileString(file).pipe(Effect.orElseSucceed(() => null)),
  /** The names in `dir`, sorted; none when it cannot be listed. */
  namesIn: (dir: string): Effect.Effect<ReadonlyArray<string>> =>
    fs.readDirectory(dir).pipe(
      Effect.map((names) => names.toSorted()),
      Effect.orElseSucceed(() => []),
    ),
})

/** `DIGEST_HASH` of `data`, in hex: what a folder's fingerprints and digest are made with. */
export const sha256 = (data: string | Uint8Array): string =>
  createHash(DIGEST_HASH).update(data).digest("hex")

/** How deep a script's folder is read for its digest: past it, a folder counts by its name alone. */
const MAX_DEPTH = 16

/**
 * The fingerprint of every file under `dir` that counts (`isDigested`), by path and content, in the
 * order of their paths. What a script's folder may not hold counts by its kind alone, never read
 * nor entered, whatever its name or the folder it is in, one left out included: a link
 * (`FOREIGN_HASH.link`, whatever it leads to) and a folder of packages (`node_modules/`,
 * `FOREIGN_HASH.packages`); `foreignEntriesOf` makes them issues. A file that cannot be read (or
 * is not a file: a pipe, a socket) counts as one, unread; a folder past `MAX_DEPTH`, by its name.
 */
export const folderFingerprintsOf = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  dir: string,
): Effect.Effect<ReadonlyArray<FileFingerprint>> =>
  Effect.gen(function* () {
    const found: Array<FileFingerprint> = []
    // `leftOut`: the folder is one the digest leaves out (`.vscode/`…): only its links and
    // folders of packages count.
    const visit = (relative: string, depth: number, leftOut: boolean): Effect.Effect<void> =>
      Effect.gen(function* () {
        const entries = yield* fs
          .readDirectory(path.join(dir, relative))
          .pipe(Effect.orElseSucceed(() => [] as Array<string>))
        for (const entry of entries.toSorted()) {
          const counts = !leftOut && isDigested(entry, relative === "")
          const inFolder = relative === "" ? entry : `${relative}/${entry}`
          const at = path.join(dir, inFolder)
          const info = yield* fs.lstat(at).pipe(Effect.orElseSucceed(() => null))
          if (info?.type === "SymbolicLink") {
            found.push({ path: inFolder, hash: FOREIGN_HASH.link })
          } else if (info?.type === "Directory" && entry === PACKAGES_FOLDER) {
            found.push({ path: `${inFolder}/`, hash: FOREIGN_HASH.packages })
          } else if (info?.type === "Directory") {
            if (depth < MAX_DEPTH) yield* visit(inFolder, depth + 1, !counts)
            else if (counts) found.push({ path: `${inFolder}/`, hash: "deep" })
          } else if (!counts) {
            continue
          } else if (info === null || info.type !== "File") {
            // Unreadable, or a pipe or a socket: never read, which could wait forever.
            found.push({ path: inFolder, hash: "unread" })
          } else {
            const bytes = yield* fs.readFile(at).pipe(Effect.orElseSucceed(() => null))
            found.push({ path: inFolder, hash: bytes === null ? "unread" : sha256(bytes) })
          }
        }
      })
    yield* visit("", 0, false)
    return found
  })

/** The digest of a folder from its files' fingerprints: one file added, removed or changed, and it differs. */
export const digestOfFingerprints = (fingerprints: ReadonlyArray<FileFingerprint>): string =>
  digestOf(fingerprints, sha256)

/** The digest of every file under `dir` that counts (`folderFingerprintsOf`). */
export const folderDigestOf = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  dir: string,
): Effect.Effect<string> => Effect.map(folderFingerprintsOf(fs, path, dir), digestOfFingerprints)
