import { realpath } from "node:fs/promises"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { Effect, FileSystem } from "effect"

/**
 * Whether paths are told apart by case on this system: not on macOS and Windows, whose usual file
 * systems take `~/.DAIVE` for `~/.daive`.
 */
const CASE_INSENSITIVE = process.platform === "darwin" || process.platform === "win32"

/** A path as this system compares it. */
const comparable = (path: string): string => (CASE_INSENSITIVE ? path.toLowerCase() : path)

/**
 * Whether `inner` is `outer` or lies inside it (both real, absolute paths). A name that only
 * starts with two dots (`..cache`) is inside; letter case counts only where the system counts it.
 */
export const isWithin = (inner: string, outer: string): boolean => {
  const path = relative(comparable(outer), comparable(inner))
  return path === "" || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path))
}

/**
 * The real path of `path`, even when it does not exist yet: the real path of its first existing
 * ancestor, and the rest as given. A link cannot lead a folder elsewhere than where it is judged,
 * and the existing part takes the case it has on the disk (the system's own `realpath`).
 */
export const realPathOf = (path: string): Effect.Effect<string, never, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    let existing = resolve(path)
    const rest: Array<string> = []
    while (!(yield* Effect.orElseSucceed(fs.exists(existing), () => false))) {
      const parent = dirname(existing)
      if (parent === existing) break
      rest.unshift(basename(existing))
      existing = parent
    }
    const found = existing
    const real = yield* Effect.tryPromise(() => realpath(found)).pipe(
      Effect.orElseSucceed(() => found),
    )
    return join(real, ...rest)
  })
