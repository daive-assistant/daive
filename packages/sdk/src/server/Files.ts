import { Context, Effect, FileSystem, Schema } from "effect"
import type { PlatformError } from "effect/PlatformError"

/**
 * Writes `text` to `file` without a reader ever seeing half of it: written beside it first, under
 * a hidden name (`.list.json.<n>.tmp`, which a folder's watcher or listing skips), then moved over
 * it. `mode`, e.g. `0o600`, is set before the move.
 */
export const writeAtomically = (
  file: string,
  text: string,
  options?: { readonly mode?: number },
): Effect.Effect<void, PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    // Beside it, hidden: a rename within one folder is atomic.
    const slash = file.lastIndexOf("/") + 1
    const temporary = `${file.slice(0, slash)}.${file.slice(slash)}.${Date.now()}.tmp`
    yield* fs.writeFileString(temporary, text)
    if (options?.mode !== undefined) yield* fs.chmod(temporary, options.mode)
    yield* fs
      .rename(temporary, file)
      .pipe(Effect.onError(() => Effect.ignore(fs.remove(temporary))))
  })

/**
 * How a file of a plugin is kept, as the core keeps its own. `schema` includes
 * `version: Schema.Literal(version)`, so that a later version of the plugin can tell what it reads.
 */
export interface FileSpec<A, I> {
  readonly schema: Schema.Codec<A, I>
  readonly version: number
  /** Raw JSON of version n → raw JSON of version n + 1. */
  readonly migrations?: Readonly<Record<number, (raw: unknown) => unknown>>
  readonly empty: A
  /** E.g. `0o600`: a wider mode is narrowed on open (and logged); writes are created with it. */
  readonly mode?: number
}

/** A file holding one value as JSON. */
export interface JsonFile<A> {
  readonly path: string
  /**
   * What the file holds: read from the disk once, on opening, then kept in memory. `empty` when
   * there is none yet, or when its content cannot be decoded (the file is then kept aside).
   */
  readonly read: Effect.Effect<A>
  /**
   * Replaces what the file holds: in memory at once, then on disk, written beside it and moved
   * over it. A write that fails is logged; the next write of the file tries again.
   */
  readonly write: (value: A) => Effect.Effect<void>
  /** Reads, changes and writes, serialized with every other write of the file. */
  readonly update: (f: (value: A) => A) => Effect.Effect<A>
}

/** A file written by a newer version: never read as empty, never overwritten. */
export class FileTooNew extends Schema.TaggedError<FileTooNew>()("FileTooNew", {
  path: Schema.String,
  found: Schema.Number,
  known: Schema.Number,
}) {}

/**
 * The plugin's own versioned JSON files, in its data folder (`PluginContext.dataDirectory`), kept
 * as the core keeps its own: a version and migrations, a broken file set aside rather than lost, a
 * newer one never overwritten, every write atomic and serialized.
 */
export class PluginFiles extends Context.Service<
  PluginFiles,
  {
    /**
     * The file `name` of its data folder (`"list.json"`, `"history/abc.json"`), its folders made.
     * Opening the same name again gives the same file.
     */
    readonly file: <A, I>(
      name: string,
      spec: FileSpec<A, I>,
    ) => Effect.Effect<JsonFile<A>, FileTooNew>
    /** Deletes the file `name` (nothing when there is none); opening it again starts from `empty`. */
    readonly remove: (name: string) => Effect.Effect<void>
  }
>()("@daive/sdk/server/PluginFiles") {}
