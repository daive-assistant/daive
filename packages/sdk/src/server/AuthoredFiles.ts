import {
  Effect,
  FileSystem,
  Option,
  Path,
  Result,
  Schema,
  type Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { fingerprint } from "../contracts/index.ts"
import { writeAtomically } from "./Files.ts"
import { PluginContext } from "./index.ts"

/**
 * A folder of the files a person writes with a plugin and keeps with the project, one JSON file
 * per thing (`<authoredDirectory>/<folder>/<id>.json`, in git): a view, a rule of a folder, an
 * agent. The files are the truth. They are read at start and again whenever the folder changes (an
 * edit by hand, a `git pull`), each by a schema that has a `version`. One file that cannot be read
 * (bad JSON, another version, a shape that does not decode) is named, with why, beside the files
 * that can, which keep working; it is never rewritten nor removed. Nothing is written, and no
 * folder made, until the first `write`.
 */

/** How often a folder that is not there yet is looked for, and a watcher that stopped started again. */
const FOLDER_POLL = "1 second"

/**
 * How often a watched folder is read again all the same: a watcher tells only what changed once it
 * watches, and may drop a change on a busy machine.
 */
const WATCHED_POLL = "5 seconds"

/** What an id may be when the plugin says nothing: a file name that stays in its folder. */
const DEFAULT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/

/** A file of the folder, read: `id` is its name without `.json`. */
export interface AuthoredFile<A> {
  readonly id: string
  /** Its path. */
  readonly file: string
  readonly value: A
  /** Of its text: it changes when the file does, however it was written. */
  readonly digest: string
}

/** Why a file cannot be read: the file is not valid JSON, is of a version this does not read, does not decode, or could not be opened. */
export type UnreadableKind = "json" | "version" | "shape" | "read"

/** A file of the folder that cannot be read, named with why. */
export interface UnreadableFile {
  readonly id: string
  readonly file: string
  readonly kind: UnreadableKind
  /** The detail, as the parser or the schema says it (English, for a person to fix the file). */
  readonly reason: string
}

/** What the folder holds: the files that read, and those that do not, each by name. */
export interface AuthoredFolder<A> {
  readonly files: ReadonlyArray<AuthoredFile<A>>
  readonly unreadable: ReadonlyArray<UnreadableFile>
}

/** Why a write or a removal is refused. `unreadable`: the file is there and cannot be read. */
export class AuthoredFileRefused extends Schema.TaggedError<AuthoredFileRefused>()(
  "AuthoredFileRefused",
  {
    id: Schema.String,
    reason: Schema.Literals(["id", "unreadable", "missing", "invalid", "write"]),
    detail: Schema.String,
  },
) {}

export interface AuthoredFiles<A> {
  /** The folder of the files (it may not exist yet). */
  readonly folder: string
  /** Now, then after every change of what the folder holds. */
  readonly changes: Stream.Stream<AuthoredFolder<A>>
  /** Now, read from the disk again. */
  readonly current: Effect.Effect<AuthoredFolder<A>>
  /** What was last read, without waiting: after a `write` or a `remove`, already their result. */
  readonly peek: () => AuthoredFolder<A>
  /**
   * Writes `value` as `<id>.json`, its folder made when it is the first. Refused when the id is
   * not a file name of this folder, when the value does not encode, and when the file is there
   * and cannot be read: it is never written over.
   */
  readonly write: (id: string, value: A) => Effect.Effect<AuthoredFile<A>, AuthoredFileRefused>
  /** Removes `<id>.json`: refused when there is none, or when it cannot be read. */
  readonly remove: (id: string) => Effect.Effect<void, AuthoredFileRefused>
}

export interface AuthoredFilesOptions<A, I> {
  /** Its folder among the plugin's authored ones (`views`). Absent: the authored folder itself. */
  readonly folder?: string | undefined
  /** One file: it includes `version: Schema.Literal(version)`. */
  readonly schema: Schema.Codec<A, I>
  readonly version: number
  /** What an id may be (a file name): by default letters, digits, `_` and `-`, at most 100. */
  readonly id?: RegExp | undefined
}

/** What it needs: the plugin's context, a file system, and the scope that keeps its watcher. */
export type AuthoredFilesEnv = PluginContext | AuthoredFilesAtEnv

/** What a folder named by its path needs (`authoredFilesAt`). */
export type AuthoredFilesAtEnv = FileSystem.FileSystem | Path.Path | Scope.Scope

const signatureOf = <A>(folder: AuthoredFolder<A>): string =>
  JSON.stringify([
    folder.files.map((one) => [one.file, one.digest]),
    folder.unreadable.map((one) => [one.file, one.kind, one.reason]),
  ])

const parseJson = (text: string): Result.Result<unknown, string> => {
  try {
    return Result.succeed(JSON.parse(text))
  } catch (error) {
    return Result.fail(error instanceof Error ? error.message : String(error))
  }
}

/** The folder `options.folder` of what the person writes with this plugin (`authoredFilesAt`). */
export const makeAuthoredFiles = <A, I>(
  options: AuthoredFilesOptions<A, I>,
): Effect.Effect<AuthoredFiles<A>, never, AuthoredFilesEnv> =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const { authoredDirectory } = yield* PluginContext
    return yield* authoredFilesAt(
      options.folder === undefined
        ? authoredDirectory
        : path.join(authoredDirectory, options.folder),
      options,
    )
  })

/**
 * The folder of authored files `folder`: read now, kept up to date (a folder that is not
 * there yet is looked for again, one that goes is read as empty, a watcher that stopped started
 * again), written one file at a time. Its state lives in the effect that builds it.
 */
export const authoredFilesAt = <A, I>(
  folder: string,
  options: Omit<AuthoredFilesOptions<A, I>, "folder">,
): Effect.Effect<AuthoredFiles<A>, never, AuthoredFilesAtEnv> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const idPattern = options.id ?? DEFAULT_ID
    const fileOf = (id: string) => path.join(folder, `${id}.json`)
    const decode = Schema.decodeUnknownResult(options.schema)
    const encode = Schema.encodeUnknownResult(options.schema)

    const readOne = (name: string) =>
      Effect.gen(function* () {
        const file = path.join(folder, name)
        const id = name.slice(0, -".json".length)
        const info = yield* fs.stat(file)
        if (info.type === "Directory") return Option.none<AuthoredFile<A> | UnreadableFile>()
        const text = yield* fs.readFileString(file)
        const unreadable = (kind: UnreadableKind, reason: string) =>
          Option.some<AuthoredFile<A> | UnreadableFile>({ id, file, kind, reason })
        const json = parseJson(text)
        if (Result.isFailure(json)) return unreadable("json", json.failure)
        const found: unknown =
          typeof json.success === "object" && json.success !== null
            ? (json.success as { readonly version?: unknown }).version
            : undefined
        if (found !== options.version) {
          return unreadable(
            "version",
            found === undefined
              ? `no version, this reads version ${options.version}`
              : `version ${String(found)}, this reads version ${options.version}`,
          )
        }
        const decoded = decode(json.success)
        if (Result.isFailure(decoded)) return unreadable("shape", decoded.failure.message)
        return Option.some<AuthoredFile<A> | UnreadableFile>({
          id,
          file,
          value: decoded.success,
          digest: fingerprint(text),
        })
      }).pipe(
        Effect.catch((cause) =>
          // A file gone between the listing and its reading is not there; any other failure is named.
          cause._tag === "PlatformError" && cause.reason._tag === "NotFound"
            ? Effect.succeed(Option.none<AuthoredFile<A> | UnreadableFile>())
            : Effect.succeed(
                Option.some<AuthoredFile<A> | UnreadableFile>({
                  id: name.slice(0, -".json".length),
                  file: path.join(folder, name),
                  kind: "read",
                  reason: cause.message,
                }),
              ),
        ),
      )

    const readAll: Effect.Effect<AuthoredFolder<A>> = Effect.gen(function* () {
      const names = yield* fs.readDirectory(folder).pipe(Effect.orElseSucceed(() => []))
      const read = yield* Effect.forEach(
        names.filter((one) => one.endsWith(".json") && !one.startsWith(".")).toSorted(),
        readOne,
        { concurrency: 8 },
      )
      const all = read.flatMap((one) => (Option.isSome(one) ? [one.value] : []))
      return {
        files: all.filter((one): one is AuthoredFile<A> => "value" in one),
        unreadable: all.filter((one): one is UnreadableFile => "kind" in one),
      }
    })

    const state = yield* SubscriptionRef.make<AuthoredFolder<A>>(yield* readAll)
    const lock = yield* Semaphore.make(1)

    /** What was read is told only when it differs from what is held: a touch of the folder tells nothing. */
    const publish = (next: AuthoredFolder<A>) =>
      Effect.suspend(() =>
        signatureOf(SubscriptionRef.getUnsafe(state)) === signatureOf(next)
          ? Effect.void
          : SubscriptionRef.set(state, next),
      )
    const reload = lock.withPermits(1)(Effect.flatMap(readAll, publish))

    const exists = fs.stat(folder).pipe(
      Effect.map((info) => info.type === "Directory"),
      Effect.orElseSucceed(() => false),
    )

    // A change on disk, by hand or by another program: read the folder again once it settles. The
    // folder may not be there yet, or go (a branch without it): looked for again, then watched
    // from a fresh read. A change made between that read and the watcher's start is told by no
    // event: the folder is read again once the watcher started, then every `WATCHED_POLL`.
    const watchOnce = Effect.gen(function* () {
      yield* reload
      if (yield* exists) {
        yield* Stream.merge(fs.watch(folder), Stream.tick(WATCHED_POLL)).pipe(
          Stream.debounce("150 millis"),
          Stream.runForEach(() => reload),
          Effect.catchCause(() => Effect.void),
        )
      }
      yield* Effect.sleep(FOLDER_POLL)
    })
    yield* Effect.forever(watchOnce).pipe(Effect.forkScoped)

    const refused = (id: string, reason: AuthoredFileRefused["reason"], detail: string) =>
      new AuthoredFileRefused({ id, reason, detail })

    const write: AuthoredFiles<A>["write"] = Effect.fn("sdk.AuthoredFiles.write")(function* (
      id: string,
      value: A,
    ) {
      if (!idPattern.test(id)) return yield* refused(id, "id", `${id} is not a file name here`)
      const encoded = encode(value)
      if (Result.isFailure(encoded)) {
        return yield* refused(id, "invalid", encoded.failure.message)
      }
      const text = `${JSON.stringify(encoded.success, null, 2)}\n`
      const file = fileOf(id)
      return yield* lock
        .withPermits(1)(
          Effect.gen(function* () {
            // Read now, not what was held: a file made unreadable since is not written over.
            const before = yield* readAll
            if (before.unreadable.some((one) => one.file === file)) {
              return yield* refused(id, "unreadable", `${file} cannot be read`)
            }
            yield* fs.makeDirectory(folder, { recursive: true })
            yield* writeAtomically(file, text).pipe(
              Effect.provideService(FileSystem.FileSystem, fs),
            )
            const after = yield* readAll
            yield* publish(after)
            return (
              after.files.find((one) => one.file === file) ?? {
                id,
                file,
                value,
                digest: fingerprint(text),
              }
            )
          }),
        )
        .pipe(
          Effect.catchTag("PlatformError", (cause) =>
            Effect.fail(refused(id, "write", cause.message)),
          ),
        )
    })

    const remove: AuthoredFiles<A>["remove"] = Effect.fn("sdk.AuthoredFiles.remove")(function* (
      id: string,
    ) {
      if (!idPattern.test(id)) return yield* refused(id, "id", `${id} is not a file name here`)
      const file = fileOf(id)
      yield* lock.withPermits(1)(
        Effect.gen(function* () {
          const before = yield* readAll
          if (before.unreadable.some((one) => one.file === file)) {
            return yield* refused(id, "unreadable", `${file} cannot be read`)
          }
          if (!before.files.some((one) => one.file === file)) {
            return yield* refused(id, "missing", `${file} is not there`)
          }
          yield* fs
            .remove(file)
            .pipe(Effect.mapError((cause) => refused(id, "write", cause.message)))
          yield* Effect.flatMap(readAll, publish)
        }),
      )
    })

    return {
      folder,
      changes: SubscriptionRef.changes(state),
      current: lock.withPermits(1)(Effect.tap(readAll, publish)),
      peek: () => SubscriptionRef.getUnsafe(state),
      write,
      remove,
    } satisfies AuthoredFiles<A>
  })
