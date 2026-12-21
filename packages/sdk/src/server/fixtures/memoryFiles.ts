import {
  type Cause,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  PlatformError,
  Queue,
  Stream,
} from "effect"

/**
 * A `FileSystem` held in memory, for the SDK's tests of what reads and writes a folder (the SDK
 * has no file system of its own to test on): only what the folder helpers use, each failing as the
 * platform's does (`NotFound` where there is nothing). A watcher of a folder is told of every
 * change under it, whoever makes it: the helper's own write, or the test writing by hand through
 * the same service, as a person's editor would.
 */

const notFound = (method: string, path: string) =>
  PlatformError.systemError({
    _tag: "NotFound",
    module: "FileSystem",
    method,
    pathOrDescriptor: path,
  })

const parentOf = (path: string): string => path.slice(0, Math.max(path.lastIndexOf("/"), 1))

const info = (type: "File" | "Directory"): FileSystem.File.Info =>
  ({ type, mtime: Option.none() }) as FileSystem.File.Info

/** The files and the folders of a disk that is empty but for `/`. */
export const memoryFileSystem = (): FileSystem.FileSystem => {
  const files = new Map<string, string>()
  const dirs = new Set<string>(["/"])
  const watchers = new Set<{
    readonly path: string
    readonly queue: Queue.Enqueue<FileSystem.WatchEvent, PlatformError.PlatformError | Cause.Done>
  }>()

  const told = (path: string) => {
    for (const watcher of watchers) {
      // What changes under the folder, and the folder itself when it goes, as a platform's tells.
      if (path === watcher.path || path.startsWith(`${watcher.path}/`)) {
        Queue.offerUnsafe(watcher.queue, { _tag: "Update", path } as FileSystem.WatchEvent)
      }
    }
  }
  const under = (folder: string) => (path: string) => path.startsWith(`${folder}/`)

  return FileSystem.makeNoop({
    // Each looks when it runs, not when it is made: an effect kept and run again sees the disk of now.
    exists: (path) => Effect.sync(() => files.has(path) || dirs.has(path)),
    stat: (path) =>
      Effect.suspend(() =>
        files.has(path)
          ? Effect.succeed(info("File"))
          : dirs.has(path)
            ? Effect.succeed(info("Directory"))
            : Effect.fail(notFound("stat", path)),
      ),
    readDirectory: (path) =>
      Effect.suspend(() =>
        dirs.has(path)
          ? Effect.succeed(
              [...files.keys(), ...dirs]
                .filter((one) => one !== path && parentOf(one) === path)
                .map((one) => one.slice(one.lastIndexOf("/") + 1)),
            )
          : Effect.fail(notFound("readDirectory", path)),
      ),
    readFileString: (path) =>
      Effect.suspend(() => {
        const text = files.get(path)
        return text === undefined
          ? Effect.fail(notFound("readFileString", path))
          : Effect.succeed(text)
      }),
    writeFileString: (path, data) =>
      Effect.suspend(() => {
        if (!dirs.has(parentOf(path))) return Effect.fail(notFound("writeFileString", path))
        files.set(path, data)
        told(path)
        return Effect.void
      }),
    makeDirectory: (path) =>
      Effect.sync(() => {
        for (let at = path; at !== "/"; at = parentOf(at)) dirs.add(at)
        told(path)
      }),
    rename: (from, to) =>
      Effect.suspend(() => {
        const text = files.get(from)
        if (text === undefined) return Effect.fail(notFound("rename", from))
        files.delete(from)
        files.set(to, text)
        told(from)
        told(to)
        return Effect.void
      }),
    remove: (path, options) =>
      Effect.suspend(() => {
        const found = files.delete(path) || dirs.delete(path)
        if (!found && options?.force !== true) return Effect.fail(notFound("remove", path))
        for (const one of [...files.keys()].filter(under(path))) files.delete(one)
        for (const one of [...dirs].filter(under(path))) dirs.delete(one)
        told(path)
        return Effect.void
      }),
    chmod: () => Effect.void,
    watch: (path) =>
      Stream.callback<FileSystem.WatchEvent, PlatformError.PlatformError>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const watcher = { path, queue }
            watchers.add(watcher)
            return watcher
          }),
          (watcher) => Effect.sync(() => void watchers.delete(watcher)),
        ),
      ),
  })
}

/** The services a folder helper needs, over a disk in memory. */
export const memoryFilesLayer = Layer.mergeAll(
  Layer.sync(FileSystem.FileSystem, memoryFileSystem),
  Path.layer,
)
