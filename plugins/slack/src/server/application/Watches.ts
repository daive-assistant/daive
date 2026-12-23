import { Refused } from "@daive/sdk/contracts"
import {
  type AuthoredFileRefused,
  type AuthoredFilesAtEnv,
  type AuthoredFolder,
  authoredFilesAt,
  PluginContext,
  type UnreadableFile,
} from "@daive/sdk/server"
import { Effect, FileSystem, Path, Semaphore, Stream } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import { Watch } from "../../shared/index.ts"

/** Where the watches are, in the plugin's data. */
export const WATCHES_FOLDER = "watches"

/** The channels I follow, and the files that do not read, each with why. */
export interface WatchList {
  /** By the id of the channel. */
  readonly watches: ReadonlyMap<string, Watch>
  readonly unreadable: ReadonlyArray<UnreadableFile>
}

/**
 * The channels I follow, one file each (`watches/<channel>.json`), which are the truth: read again
 * when they change, by another hand too. A file that does not read is listed with why, and never
 * written over nor removed. Only I read them: they hold what Claude wrote of private channels.
 */
export interface Watches {
  /** Now, then on every change. */
  readonly changes: Stream.Stream<WatchList>
  /** What was last read, without waiting: after a write, already its result. */
  readonly now: () => WatchList
  readonly save: (watch: Watch) => Effect.Effect<void, Refused>
  /** Changes the watch of `channel`, one change at a time; `null` when I do not follow it. */
  readonly update: (
    channel: string,
    f: (watch: Watch) => Watch,
  ) => Effect.Effect<Watch | null, Refused>
  /** Stops following `channel`, and erases what was kept of it; nothing when I do not. */
  readonly remove: (channel: string) => Effect.Effect<void, Refused>
}

/** A file named after another channel than its own is no watch. */
const listOf = ({ files, unreadable }: AuthoredFolder<Watch>): WatchList => ({
  watches: new Map(
    files.flatMap(({ id, value }) => (id === value.channel ? [[id, value] as const] : [])),
  ),
  unreadable: [
    ...unreadable,
    ...files.flatMap(({ id, file, value }) =>
      id === value.channel
        ? []
        : [{ id, file, kind: "shape" as const, reason: `it is the watch of ${value.channel}` }],
    ),
  ],
})

const refusedOf = ({ reason }: AuthoredFileRefused) =>
  new Refused({
    message: M.text(reason === "unreadable" ? "watch.unreadable" : "watch.notWritten"),
  })

export const makeWatches: Effect.Effect<Watches, never, PluginContext | AuthoredFilesAtEnv> =
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { dataDirectory } = yield* PluginContext
    const folder = path.join(dataDirectory, WATCHES_FOLDER)
    const files = yield* authoredFilesAt(folder, { schema: Watch, version: 1 })
    const writing = yield* Semaphore.make(1)

    const now = () => listOf(files.peek())

    const write = (watch: Watch) =>
      Effect.gen(function* () {
        const { channel } = watch
        if (now().unreadable.some((one) => one.id === channel)) {
          return yield* new Refused({ message: M.text("watch.unreadable") })
        }
        // The folder first, so that no one else reads a file before it is narrowed.
        yield* fs.makeDirectory(folder, { recursive: true }).pipe(
          Effect.andThen(fs.chmod(folder, 0o700)),
          Effect.mapError(() => new Refused({ message: M.text("watch.notWritten") })),
        )
        const { file } = yield* files.write(channel, watch).pipe(Effect.mapError(refusedOf))
        yield* fs
          .chmod(file, 0o600)
          .pipe(Effect.mapError(() => new Refused({ message: M.text("watch.notWritten") })))
      })

    return {
      changes: Stream.map(files.changes, listOf),
      now,
      save: (watch) => writing.withPermits(1)(write(watch)),
      update: (channel, f) =>
        writing.withPermits(1)(
          Effect.gen(function* () {
            const held = now().watches.get(channel)
            if (held === undefined) return null
            const next = f(held)
            yield* write(next)
            return next
          }),
        ),
      remove: (channel) =>
        writing.withPermits(1)(
          files.remove(channel).pipe(
            Effect.catchIf(
              ({ reason }) => reason === "missing",
              () => Effect.void,
            ),
            Effect.mapError(refusedOf),
          ),
        ),
    }
  })
