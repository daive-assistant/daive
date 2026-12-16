import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path"
import { Effect, FileSystem } from "effect"

/** Whether `inner` is `outer` or lies inside it (both real, absolute paths). */
export const isWithin = (inner: string, outer: string): boolean => {
  const path = relative(outer, inner)
  return path === "" || (!path.startsWith("..") && !isAbsolute(path))
}

/**
 * The real path of `path`, even when it does not exist yet: the real path of its first existing
 * ancestor, and the rest as given. A link cannot lead a folder elsewhere than where it is judged.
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
    const real = yield* Effect.orElseSucceed(fs.realPath(existing), () => existing)
    return join(real, ...rest)
  })
