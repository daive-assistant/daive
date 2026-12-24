import { fingerprint, type Issue, issueOf, Refused } from "@daive/sdk/contracts"
import { PluginContext, writeAtomically } from "@daive/sdk/server"
import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Result,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { ScheduleMessages } from "../../messages.ts"
import {
  decodeDocumentJson,
  isNewer,
  NAME_PATTERN,
  type ScheduleDocument,
  scheduleIssues,
  textOf,
} from "../../shared/document.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { localZone } from "./zone.ts"

/** How often a folder that is not there yet is looked for, and a watcher that stopped started again. */
const FOLDER_POLL = "1 second"

/** How often the watched folder is read besides: a loaded machine loses events. */
const WATCHED_POLL = "5 seconds"

/** The code of the issue a file of a newer version gives. */
const NEWER = `${ScheduleMessages.namespace}.issue.newer`

const parseJson = (text: string): Result.Result<unknown, string> => {
  try {
    return Result.succeed(JSON.parse(text))
  } catch (error) {
    return Result.fail(error instanceof Error ? error.message : String(error))
  }
}

/**
 * The entry of the schedule file `name` whose text is `text`, as the folder has it (what this
 * machine knows of it is added apart): its document when it decodes, and its problems, by field.
 * A file of another version, or that is not JSON, is `unreadable`, with why, and stays as it is.
 * Pure: `zone` and `now` are what its moment is checked against.
 */
export const entryOf = (
  name: string,
  text: string,
  file: string,
  zone: string,
  now: number,
): ScheduleEntry => {
  const base = { name, digest: fingerprint(text), file, here: null }
  const unreadable = (issue: Issue): ScheduleEntry => ({
    ...base,
    document: null,
    issues: [issue],
    state: "unreadable",
  })
  const json = parseJson(text)
  if (Result.isFailure(json)) {
    return unreadable(issueOf(ScheduleMessages.text("issue.unreadable", { reason: json.failure })))
  }
  if (isNewer(json.success)) return unreadable(issueOf(ScheduleMessages.text("issue.newer")))
  const decoded = decodeDocumentJson(json.success)
  if (Result.isFailure(decoded)) {
    return unreadable(
      issueOf(ScheduleMessages.text("issue.unreadable", { reason: decoded.failure.message })),
    )
  }
  const document = decoded.success
  const issues = scheduleIssues(document, null, zone, now)
  return {
    ...base,
    document,
    state: "kept",
    issues: NAME_PATTERN.test(name)
      ? issues
      : [...issues, issueOf(ScheduleMessages.text("issue.fileName", { name }))],
  }
}

/** Whether `entry` is a file of a newer Daive: never written over. */
const isNewerEntry = (entry: ScheduleEntry): boolean =>
  entry.issues.some((issue) => issue.code === NEWER)

/**
 * The schedules of the project, one JSON file each in the plugin's authored folder
 * (`<project>/schedules/<name>.json`, in git with the project): the file is the truth of what and
 * when. Read at start, again on every change of the folder (an edit by hand, a `git pull`, a branch
 * without it), and after each write. The folder is made by the first schedule written.
 */
export class ScheduleStore extends Context.Service<
  ScheduleStore,
  {
    /** The folder of the schedules' files (it may not exist yet). */
    readonly folder: string
    /**
     * Whether the folder is in a git working tree: a `.git` beside it or above, looked for once,
     * without running git. Its files then go to everyone at their next pull.
     */
    readonly inGit: boolean
    /** Every file, by name, at once and then on every change. */
    readonly entries: Stream.Stream<ReadonlyArray<ScheduleEntry>>
    readonly current: Effect.Effect<ReadonlyArray<ScheduleEntry>>
    /** Reads the folder again now (after a change the watcher has not seen yet). */
    readonly refresh: Effect.Effect<void>
    /**
     * Writes `document` as `<name>.json`. `base`: the digest of the file read, `null` for a new
     * one. Refused when the file changed since (`base` is not its digest now), when a new one's
     * name is taken, when it is gone, or when a newer Daive wrote it.
     */
    readonly write: (
      name: string,
      document: ScheduleDocument,
      base: string | null,
    ) => Effect.Effect<ScheduleEntry, Refused>
    /** Deletes the file `name`, read as `base`; refused when it changed since or is not there. */
    readonly remove: (name: string, base: string) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-schedules/ScheduleStore") {
  static readonly layer = Layer.effect(
    ScheduleStore,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const context = yield* PluginContext
      const folder = context.authoredDirectory
      const fileOf = (name: string) => path.join(folder, `${name}.json`)

      // A `.git` (a folder, or the file of a worktree) in the folder's parent or above.
      const inGit = yield* Effect.gen(function* () {
        let at = path.dirname(folder)
        for (;;) {
          if (yield* fs.exists(path.join(at, ".git")).pipe(Effect.orElseSucceed(() => false))) {
            return true
          }
          const up = path.dirname(at)
          if (up === at) return false
          at = up
        }
      })

      const exists = fs.stat(folder).pipe(
        Effect.map((info) => info.type === "Directory"),
        Effect.orElseSucceed(() => false),
      )

      const readOne = (file: string, zone: string, now: number) =>
        Effect.map(fs.readFileString(file), (text) =>
          entryOf(path.basename(file, ".json"), text, file, zone, now),
        ).pipe(Effect.option)

      const readAll = Effect.gen(function* () {
        const names = yield* fs.readDirectory(folder).pipe(Effect.orElseSucceed(() => []))
        const files = names.filter((one) => one.endsWith(".json") && !one.startsWith("."))
        const zone = yield* localZone
        const now = yield* Clock.currentTimeMillis
        const read = yield* Effect.forEach(
          files.toSorted(),
          (one) => readOne(path.join(folder, one), zone, now),
          { concurrency: 8 },
        )
        return read.flatMap((one) => (Option.isSome(one) ? [one.value] : []))
      })

      const state = yield* SubscriptionRef.make<ReadonlyArray<ScheduleEntry>>(yield* readAll)
      const lock = yield* Semaphore.make(1)
      const reload = lock.withPermits(1)(
        Effect.flatMap(readAll, (all) =>
          // A read that finds the same files tells nobody.
          JSON.stringify(all) === JSON.stringify(SubscriptionRef.getUnsafe(state))
            ? Effect.void
            : SubscriptionRef.set(state, all),
        ),
      )

      // A change on disk, by hand or by another program: read the folder again once it settles.
      // The folder may not be there yet, or go (a branch without it): looked for again, then
      // watched from a fresh read, and read again every `WATCHED_POLL` for what a watcher misses.
      const watchOnce = Effect.gen(function* () {
        if (!(yield* exists)) {
          if ((yield* SubscriptionRef.get(state)).length > 0) yield* reload
          return yield* Effect.sleep(FOLDER_POLL)
        }
        yield* reload
        yield* Stream.merge(fs.watch(folder), Stream.tick(WATCHED_POLL)).pipe(
          Stream.debounce("150 millis"),
          Stream.runForEach(() => reload),
          Effect.catchCause(() => Effect.void),
        )
        yield* Effect.sleep(FOLDER_POLL)
      })
      yield* Effect.forever(watchOnce).pipe(Effect.forkScoped)

      const current = SubscriptionRef.get(state)

      const writeFile = (file: string, text: string) =>
        Effect.gen(function* () {
          yield* fs.makeDirectory(folder, { recursive: true })
          yield* writeAtomically(file, text)
        }).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.mapError(
            (cause) =>
              new Refused({
                message: ScheduleMessages.text("refused.write", { reason: cause.message }),
              }),
          ),
        )

      const write = Effect.fn("schedules.ScheduleStore.write")(function* (
        name: string,
        document: ScheduleDocument,
        base: string | null,
      ) {
        return yield* lock.withPermits(1)(
          Effect.gen(function* () {
            if (!NAME_PATTERN.test(name)) {
              return yield* new Refused({
                message: ScheduleMessages.text("refused.unknown", { name }),
              })
            }
            const before = (yield* readAll).find((one) => one.name === name)
            if (base === null && before !== undefined) {
              return yield* new Refused({ message: ScheduleMessages.text("refused.changed") })
            }
            if (base !== null && before === undefined) {
              return yield* new Refused({
                message: ScheduleMessages.text("refused.unknown", { name }),
              })
            }
            if (before !== undefined && isNewerEntry(before)) {
              return yield* new Refused({ message: ScheduleMessages.text("refused.newer") })
            }
            if (before !== undefined && before.digest !== base) {
              return yield* new Refused({ message: ScheduleMessages.text("refused.changed") })
            }
            const file = fileOf(name)
            const text = textOf(document)
            yield* writeFile(file, text)
            const after = yield* readAll
            yield* SubscriptionRef.set(state, after)
            return (
              after.find((one) => one.name === name) ??
              entryOf(name, text, file, yield* localZone, yield* Clock.currentTimeMillis)
            )
          }),
        )
      })

      // Only a file of the folder that the store lists, never a path that leaves the folder.
      const removable = (name: string, all: ReadonlyArray<ScheduleEntry>) =>
        path.basename(name) === name &&
        !name.startsWith(".") &&
        path.dirname(path.resolve(fileOf(name))) === path.resolve(folder) &&
        all.some((one) => one.name === name)

      const remove = Effect.fn("schedules.ScheduleStore.remove")(function* (
        name: string,
        base: string,
      ) {
        yield* lock.withPermits(1)(
          Effect.gen(function* () {
            const all = yield* readAll
            if (!removable(name, all)) {
              return yield* new Refused({
                message: ScheduleMessages.text("refused.unknown", { name }),
              })
            }
            if (all.find((one) => one.name === name)?.digest !== base) {
              return yield* new Refused({ message: ScheduleMessages.text("refused.changed") })
            }
            yield* fs.remove(fileOf(name)).pipe(
              Effect.mapError(
                (cause) =>
                  new Refused({
                    message: ScheduleMessages.text("refused.write", { reason: cause.message }),
                  }),
              ),
            )
            yield* Effect.flatMap(readAll, (after) => SubscriptionRef.set(state, after))
          }),
        )
      })

      return ScheduleStore.of({
        folder,
        inGit,
        entries: SubscriptionRef.changes(state),
        current,
        refresh: reload,
        write,
        remove,
      })
    }),
  )
}
