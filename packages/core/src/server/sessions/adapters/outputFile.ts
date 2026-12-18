import { constants } from "node:fs"
import { lstat, open, realpath } from "node:fs/promises"
import { isAbsolute, relative } from "node:path"

/**
 * Reading the file that the report of a task names for what it printed. The path comes from
 * Claude Code's typed field, never from a text, and it leaves Daive nowhere: what is read here is
 * the end of a plain file, 8 kB at most, under one of the folders Claude Code writes in.
 */

/** How much of the end of a file is read. */
export const OUTPUT_FILE_BYTES = 8_192

export interface OutputFileRead {
  readonly output: string
  readonly totalBytes: number
  readonly truncated: boolean
}

const isMissing = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error.code === "ENOENT" || error.code === "ENOTDIR")

const within = (folder: string, path: string) => {
  const inside = relative(folder, path)
  return inside !== "" && !inside.startsWith("..") && !isAbsolute(inside)
}

/** The roots as they really are on disk: a folder that does not exist holds nothing. */
const realRoots = async (roots: ReadonlyArray<string>) => {
  const real: Array<string> = []
  for (const root of roots) {
    try {
      real.push(await realpath(root))
    } catch {
      // A root that is not there holds no file.
    }
  }
  return real
}

/** `bytes` as text, with the cut character at its start dropped when the read began in the middle of one. */
const textOf = (bytes: Buffer, fromStart: boolean): string => {
  let start = 0
  if (!fromStart) {
    // UTF-8 continuation bytes (10xxxxxx) that start a cut read belong to a character not read.
    while (start < bytes.length && start < 4 && ((bytes[start] ?? 0) & 0xc0) === 0x80) start++
  }
  return bytes.subarray(start).toString("utf8")
}

/**
 * The end of the file `path`, or `"refused"`, or `null` when there is none. Refused: a path that
 * is not absolute, a link (checked on the path itself, then on where it really leads), anything
 * but a plain file, and a file that does not lie under one of `roots` (the temporary folder and
 * Claude Code's own) once every link on the way is resolved.
 */
export const readOutputFile = async (
  path: string,
  roots: ReadonlyArray<string>,
): Promise<OutputFileRead | "refused" | null> => {
  if (!isAbsolute(path) || path.includes("\0")) return "refused"
  let real: string
  try {
    const found = await lstat(path)
    if (found.isSymbolicLink() || !found.isFile()) return "refused"
    real = await realpath(path)
  } catch (error) {
    if (isMissing(error)) return null
    throw error
  }
  const allowed = await realRoots(roots)
  if (!allowed.some((root) => within(root, real))) return "refused"
  let handle: Awaited<ReturnType<typeof open>>
  try {
    // Not following a link that appeared since: what is read is what was checked.
    handle = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW)
  } catch (error) {
    if (isMissing(error)) return null
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ELOOP") {
      return "refused"
    }
    throw error
  }
  try {
    const found = await handle.stat()
    if (!found.isFile()) return "refused"
    const from = Math.max(0, found.size - OUTPUT_FILE_BYTES)
    const bytes = Buffer.alloc(Math.min(found.size, OUTPUT_FILE_BYTES))
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, from)
    return {
      output: textOf(bytes.subarray(0, bytesRead), from === 0),
      totalBytes: found.size,
      truncated: from > 0,
    }
  } finally {
    await handle.close()
  }
}
