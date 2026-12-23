import { join } from "node:path"
import type { FileSpec, JsonFile } from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Schema, Semaphore } from "effect"

/** A file of the home is kept as a plugin's own files (`PluginFiles`), which are files of it too. */
export type { FileSpec, JsonFile } from "@daive/sdk/server"

/** A file written by a newer Daive: never read as empty, never overwritten. */
export class HomeFileTooNew extends Schema.TaggedError<HomeFileTooNew>()("HomeFileTooNew", {
  path: Schema.String,
  found: Schema.Number,
  known: Schema.Number,
}) {}

/**
 * A plugin whose id is the name of a folder a project keeps for itself (`RESERVED_PROJECT_FOLDERS`,
 * or a dot folder): what the person writes with it would land in that folder (`authoredOf`).
 */
export class AuthoredFolderReserved extends Schema.TaggedError<AuthoredFolderReserved>()(
  "AuthoredFolderReserved",
  { pluginId: Schema.String },
) {}

/** How a home is laid out beyond its own folder. */
export interface HomeOptions {
  /**
   * The folder that holds a folder per plugin for what the person writes with it (`authoredOf`):
   * the project's own folder in the real app, so that it goes in git with the project. Without
   * it, `<home>/authored`: a sandbox or a test never writes in a project.
   */
  readonly authored?: string
}

/**
 * Daive's state folder on this machine, for one project: what the core keeps (versioned JSON
 * files, folders) and a folder per plugin for what each keeps; and where what the person writes
 * with a plugin goes (`authoredOf`).
 */
export class Home extends Context.Service<
  Home,
  {
    /** The state folder: where everything the home holds is. */
    readonly directory: string
    /** The file `name` of the home. Opening the same name again gives the same file. */
    readonly file: <A, I>(
      name: string,
      spec: FileSpec<A, I>,
    ) => Effect.Effect<JsonFile<A>, HomeFileTooNew>
    /**
     * Deletes the file `name` of the home (nothing when there is none) and forgets it: opening it
     * again starts from `empty`.
     */
    readonly remove: (name: string) => Effect.Effect<void>
    /**
     * Forgets the open file `name`, left on disk as it is: the next `file(name, spec)` opens it
     * with that spec (a plugin reloaded, whose files may have another spec).
     */
    readonly forget: (name: string) => Effect.Effect<void>
    /** The folder `name` of the home, created on first use. */
    readonly folder: (name: string) => Effect.Effect<string>
    /** The folder of the plugin `pluginId`'s own files (`data/<id>`), created on first use. */
    readonly dataOf: (pluginId: string) => Effect.Effect<string>
    /**
     * The folder of what the person writes with the plugin `pluginId` (`<authored>/<id>`, see
     * `HomeOptions`), never created here: a plugin that writes nothing leaves no folder behind.
     * Refused for an id that is a folder a project keeps for itself.
     */
    readonly authoredOf: (pluginId: string) => Effect.Effect<string, AuthoredFolderReserved>
    /** The folder of the schemas I write (`<authored>/schemas`), the core's own beside the plugins'. */
    readonly schemas: string
    /** The folder of the project's variables (`<authored>/variables`), the core's own too. */
    readonly variables: string
    /** The folder of the events I write (`<authored>/events`), the core's own too. */
    readonly customEvents: string
  }
>()("@daive/core/server/platform/Home") {
  /** The home at `directory`, created when missing. */
  static readonly layerAt = (
    directory: string,
    options: HomeOptions = {},
  ): Layer.Layer<Home, never, FileSystem.FileSystem> =>
    Layer.effect(
      Home,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* Effect.orDie(fs.makeDirectory(directory, { recursive: true }))
        const opened = new Map<string, JsonFile<unknown>>()
        const opening = yield* Semaphore.make(1)

        const folderAt = (path: string) =>
          Effect.as(Effect.orDie(fs.makeDirectory(path, { recursive: true })), path)

        // Generic, which `Effect.fn` would erase: the span is named by hand, as `Effect.fn` would.
        const file = <A, I>(name: string, spec: FileSpec<A, I>) =>
          opening
            .withPermits(1)(
              Effect.gen(function* () {
                const known = opened.get(name)
                // One name holds one file, opened with one spec: the cached one is of type A.
                if (known !== undefined) return known as JsonFile<A>
                const created = yield* openFile(fs, join(directory, name), spec)
                opened.set(name, created as JsonFile<unknown>)
                return created
              }),
            )
            .pipe(Effect.withSpan("platform.Home.file"))

        const remove = Effect.fn("platform.Home.remove")(function* (name: string) {
          yield* opening.withPermits(1)(
            Effect.gen(function* () {
              const path = opened.get(name)?.path ?? join(directory, name)
              opened.delete(name)
              yield* fs
                .remove(path, { force: true })
                .pipe(
                  Effect.catch((error) =>
                    Effect.logWarning(`${name} could not be removed`, error.reason._tag),
                  ),
                )
            }),
          )
        })

        const forget = Effect.fn("platform.Home.forget")(function* (name: string) {
          yield* opening.withPermits(1)(Effect.sync(() => opened.delete(name)))
        })

        const authored = options.authored ?? join(directory, AUTHORED_FOLDER)
        return Home.of({
          directory,
          schemas: join(authored, SCHEMAS_FOLDER),
          variables: join(authored, VARIABLES_FOLDER),
          customEvents: join(authored, CUSTOM_EVENTS_FOLDER),
          file,
          remove,
          forget,
          folder: Effect.fn("platform.Home.folder")(function* (name: string) {
            return yield* folderAt(join(directory, name))
          }),
          dataOf: Effect.fn("platform.Home.dataOf")(function* (pluginId: string) {
            return yield* folderAt(join(directory, PLUGINS_DATA_FOLDER, pluginId))
          }),
          authoredOf: Effect.fn("platform.Home.authoredOf")(function* (pluginId: string) {
            if (isReservedFolder(pluginId)) return yield* new AuthoredFolderReserved({ pluginId })
            return join(authored, pluginId)
          }),
        })
      }),
    )

  /**
   * The home at `directory`, held by this process alone: two servers on one home would each write
   * over what the other keeps. `server.pid` says which process holds it; a server that finds it
   * held by one that still runs stops there. The lock goes with the layer.
   */
  static readonly exclusive = (
    directory: string,
    options: HomeOptions = {},
  ): Layer.Layer<Home, never, FileSystem.FileSystem> =>
    Layer.effectDiscard(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        // After the home is made: its folder exists.
        yield* Home
        const lock = join(directory, PID_FILE)
        const holder = Number(yield* Effect.orElseSucceed(fs.readFileString(lock), () => ""))
        if (Number.isInteger(holder) && holder > 0 && holder !== process.pid && isRunning(holder)) {
          return yield* Effect.die(
            new Error(
              `Another Daive (process ${holder}) already runs on ${directory}: stop it first.`,
            ),
          )
        }
        yield* Effect.acquireRelease(
          Effect.orDie(fs.writeFileString(lock, String(process.pid))),
          () => Effect.ignore(fs.remove(lock)),
        )
      }),
    ).pipe(Layer.provideMerge(Home.layerAt(directory, options)))
}

/** The lock of a home: the id of the process that holds it. */
export const PID_FILE = "server.pid"

/** The folder of the home that holds a folder per plugin, for what each keeps (`dataOf`). */
export const PLUGINS_DATA_FOLDER = "data"

/**
 * The folder of a home that holds a folder per plugin for what the person writes with it, when
 * the home is not given the project's (`HomeOptions.authored`): a sandbox's, a test's.
 */
export const AUTHORED_FOLDER = "authored"

/** The folder of a project that holds the schemas I write (`Home.schemas`). */
export const SCHEMAS_FOLDER = "schemas"

/** The folder of a project that holds its variables (`Home.variables`). */
export const VARIABLES_FOLDER = "variables"

/** The folder of a project that holds the events I write (`Home.customEvents`). */
export const CUSTOM_EVENTS_FOLDER = "events"

/**
 * The folders of a project that a plugin's folder there may not be (`authoredOf`): its packages,
 * its own plugins, its seeds, its code, the core's schemas, variables and events. A dot folder (git's, Daive's state) is refused too.
 */
export const RESERVED_PROJECT_FOLDERS: ReadonlyArray<string> = [
  "node_modules",
  "plugins",
  "fixtures",
  "src",
  SCHEMAS_FOLDER,
  VARIABLES_FOLDER,
  CUSTOM_EVENTS_FOLDER,
]

/**
 * Whether `pluginId` may not name a folder of a project: a reserved one, a dot folder, or a name
 * that is no single folder at all. Pure.
 */
export const isReservedFolder = (pluginId: string): boolean =>
  pluginId === "" ||
  pluginId.startsWith(".") ||
  pluginId.includes("/") ||
  pluginId.includes("\\") ||
  RESERVED_PROJECT_FOLDERS.includes(pluginId)

/** Whether the process `pid` runs: signal 0 only asks. */
const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // It runs, as someone else's.
    return error instanceof Error && "code" in error && error.code === "EPERM"
  }
}

const VERSIONED = Schema.Struct({ version: Schema.Number })

/**
 * What the text of a file is, before its schema: JSON of a version, or text that is not JSON. A
 * file that cannot be read at all (a permission, too many open files) is none of these: opening
 * it stops there, and the file stays as it is.
 */
type Raw =
  | { readonly _tag: "Missing" }
  | { readonly _tag: "NotJson" }
  | { readonly _tag: "Json"; readonly json: unknown; readonly version: number | null }

const openFile = <A, I>(
  fs: FileSystem.FileSystem,
  path: string,
  spec: FileSpec<A, I>,
): Effect.Effect<JsonFile<A>, HomeFileTooNew> =>
  Effect.gen(function* () {
    const lock = yield* Semaphore.make(1)
    const decode = Schema.decodeUnknownEffect(spec.schema)
    const encode = Schema.encodeEffect(spec.schema)

    const rawOf: Effect.Effect<Raw> = fs.readFileString(path).pipe(
      Effect.map((text): Raw => {
        try {
          const json: unknown = JSON.parse(text)
          const versioned = Schema.decodeUnknownOption(VERSIONED)(json)
          return {
            _tag: "Json",
            json,
            version: versioned._tag === "Some" ? versioned.value.version : null,
          }
        } catch {
          // The parser's message quotes the text around the error: never kept, never logged.
          return { _tag: "NotJson" }
        }
      }),
      Effect.catch((error) =>
        error.reason._tag === "NotFound"
          ? Effect.succeed<Raw>({ _tag: "Missing" })
          : // Never taken for a broken file: what it holds is still there, untouched.
            Effect.die(
              new Error(`${path} could not be read (${error.reason._tag}); left as it is`),
            ),
      ),
    )

    // A file whose content cannot be decoded is kept aside, never overwritten: it may hold what a
    // bug must not erase. Daive goes on with `empty`. `why` is a fixed reason, never the parser's
    // or the schema's message, which can quote what the file holds (a secret).
    const putAside = (why: string) =>
      Effect.gen(function* () {
        const aside = `${path}.unreadable-${Date.now()}`
        yield* Effect.logWarning(`${path} cannot be read (${why}); kept as ${aside}`)
        yield* Effect.ignore(fs.rename(path, aside))
        return spec.empty
      })

    const migrate = (json: unknown, from: number): unknown | undefined => {
      let current = json
      for (let version = from; version < spec.version; version++) {
        const step = spec.migrations?.[version]
        if (step === undefined) return undefined
        current = step(current)
      }
      return current
    }

    const tooNew = (found: number) => new HomeFileTooNew({ path, found, known: spec.version })

    const readChecked: Effect.Effect<A, HomeFileTooNew> = Effect.gen(function* () {
      const raw = yield* rawOf
      if (raw._tag === "Missing") return spec.empty
      if (raw._tag === "NotJson") return yield* putAside("not valid JSON")
      if (raw.version !== null && raw.version > spec.version) return yield* tooNew(raw.version)
      const migrated =
        raw.version !== null && raw.version < spec.version
          ? migrate(raw.json, raw.version)
          : raw.json
      if (migrated === undefined) return yield* putAside(`no migration from version ${raw.version}`)
      return yield* decode(migrated).pipe(Effect.catch(() => putAside("does not match its schema")))
    })

    if (spec.mode !== undefined) {
      const mode = spec.mode
      yield* fs.stat(path).pipe(
        Effect.flatMap((info) =>
          (info.mode & 0o777 & ~mode) === 0
            ? Effect.void
            : Effect.andThen(
                Effect.logWarning(`${path} was readable beyond mode ${mode.toString(8)}; narrowed`),
                fs.chmod(path, mode),
              ),
        ),
        Effect.catch((error) =>
          error.reason._tag === "NotFound"
            ? Effect.void
            : Effect.logError(`${path} mode could not be checked`, error.reason._tag),
        ),
      )
    }

    // Read once, on opening, which checks the version: a newer Daive's file stops whoever opens
    // it. While the server runs, the file is its own (one server per home), so what it holds is
    // kept in memory: a read never goes back to the disk, and a write that fails loses nothing of
    // what this server knows.
    let current: A = yield* readChecked

    const writeUnlocked = (value: A) =>
      Effect.gen(function* () {
        // A value its own schema refuses is a bug of whoever built it: said at once.
        const encoded = yield* Effect.orDie(encode(value))
        current = value
        const text = `${JSON.stringify(encoded, null, 2)}\n`
        const temporary = `${path}.tmp`
        yield* Effect.ignore(fs.remove(temporary))
        yield* fs.writeFileString(
          temporary,
          text,
          spec.mode === undefined ? undefined : { mode: spec.mode },
        )
        if (spec.mode !== undefined) yield* fs.chmod(temporary, spec.mode)
        yield* fs.rename(temporary, path)
      }).pipe(
        // What is in memory is the value; the next write of the file tries the disk again.
        Effect.catch((error) =>
          Effect.logError(`${path} could not be written; kept in memory`, error.reason._tag),
        ),
      )

    const read = Effect.sync(() => current)
    const write = (value: A) => lock.withPermits(1)(writeUnlocked(value))
    const update = (f: (value: A) => A) =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          const next = f(current)
          yield* writeUnlocked(next)
          return next
        }),
      )

    return { path, read, write, update } satisfies JsonFile<A>
  })
