import { fingerprint, followSpecs, issueOf, type NamedSchema, Refused } from "@daive/sdk/contracts"
import {
  Catalog,
  followNamedSchemas,
  type NamedSchemas,
  PluginContext,
  writeAtomically,
} from "@daive/sdk/server"
import {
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
import { AgentMessages } from "../../messages.ts"
import { type AgentDocument, decodeDocumentJson, textOf } from "../../shared/document.ts"
import { agentIssues } from "../../shared/issues.ts"
import type { AgentEntry } from "../../shared/rpcs.ts"

export { textOf }

/** How often a folder that is not there yet is looked for, and a watcher that stopped started again. */
const FOLDER_POLL = "1 second"

/** How often the watched folder is read besides: a loaded machine loses events. */
const WATCHED_POLL = "5 seconds"

const parseJson = (text: string): Result.Result<unknown, string> => {
  try {
    return Result.succeed(JSON.parse(text))
  } catch (error) {
    return Result.fail(error instanceof Error ? error.message : String(error))
  }
}

/**
 * The entry of the agent file `name` whose text is `text`: its document when it decodes, and its
 * problems, by field, each schema its inputs and outputs refer to as it is in `schemas`. A file of another version does not decode: it is listed with why, and stays
 * as it is. Pure: the store, the drafts and their tests read files through it.
 */
export const entryOf = (
  name: string,
  text: string,
  file: string,
  updatedAt: number,
  schemas: ReadonlyArray<NamedSchema> = [],
): AgentEntry => {
  const base = { name, digest: fingerprint(text), file, updatedAt }
  const json = parseJson(text)
  const decoded = Result.isFailure(json)
    ? json
    : Result.mapError(decodeDocumentJson(json.success), (error) => error.message)
  if (Result.isFailure(decoded)) {
    return {
      ...base,
      document: null,
      issues: [issueOf(AgentMessages.text("issue.unreadable", { reason: decoded.failure }))],
    }
  }
  const { inputs, outputs, ...rest } = decoded.success
  const document: AgentDocument = {
    ...rest,
    inputs: followSpecs(inputs, schemas),
    ...(outputs === undefined ? {} : { outputs: followSpecs(outputs, schemas) }),
  }
  const issues = agentIssues(document)
  return {
    ...base,
    document,
    issues:
      document.name === name
        ? issues
        : [...issues, issueOf(AgentMessages.text("issue.fileName", { name }), "name")],
  }
}

/**
 * The agents of the project, one JSON file each in the plugin's authored folder
 * (`<project>/agents/<name>.json`, in git with the project): the file is the truth. Read at start,
 * again on every change of the folder (an edit by hand, in an editor, by Claude, a `git pull`), and
 * after each save. The folder is made by the first save: a project with no agent has none.
 */
export class AgentStore extends Context.Service<
  AgentStore,
  {
    /** The folder of the agents' files (it may not exist yet). */
    readonly folder: string
    /** The named schemas the agents follow. */
    readonly schemas: NamedSchemas
    /** Every agent, by name, at once and then on every change. */
    readonly entries: Stream.Stream<ReadonlyArray<AgentEntry>>
    readonly current: Effect.Effect<ReadonlyArray<AgentEntry>>
    /** Reads the folder again now (after a change the watcher has not seen yet). */
    readonly refresh: Effect.Effect<void>
    readonly get: (name: string) => Effect.Effect<AgentEntry | undefined>
    /**
     * Writes `document` as `<name>.json`. Refused when it has problems, when `base` is not the
     * digest of the file now (it changed since the editor read it), or when its name is another
     * agent's. `previous`: the name it had, whose file goes when it was renamed.
     */
    readonly save: (
      document: AgentDocument,
      previous: string | null,
      base: string | null,
    ) => Effect.Effect<AgentEntry, Refused>
    readonly remove: (name: string) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-agents/AgentStore") {
  static readonly layer = Layer.effect(
    AgentStore,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const context = yield* PluginContext
      const folder = context.authoredDirectory
      const schemas = yield* followNamedSchemas(yield* Catalog)
      const fileOf = (name: string) => path.join(folder, `${name}.json`)

      const exists = fs.stat(folder).pipe(
        Effect.map((info) => info.type === "Directory"),
        Effect.orElseSucceed(() => false),
      )

      const readOne = (file: string) =>
        Effect.gen(function* () {
          const name = path.basename(file, ".json")
          const text = yield* fs.readFileString(file)
          const info = yield* fs.stat(file)
          const updatedAt = Option.match(info.mtime, {
            onNone: () => 0,
            onSome: (date) => date.getTime(),
          })
          return entryOf(name, text, file, updatedAt, yield* schemas.now)
        }).pipe(Effect.option)

      const readAll = Effect.gen(function* () {
        const names = yield* fs.readDirectory(folder).pipe(Effect.orElseSucceed(() => []))
        const files = names.filter((one) => one.endsWith(".json") && !one.startsWith("."))
        const read = yield* Effect.forEach(
          files.toSorted(),
          (one) => readOne(path.join(folder, one)),
          { concurrency: 8 },
        )
        return read.flatMap((one) => (Option.isSome(one) ? [one.value] : []))
      })

      const state = yield* SubscriptionRef.make<ReadonlyArray<AgentEntry>>(yield* readAll)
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
        if (!(yield* exists)) return yield* Effect.sleep(FOLDER_POLL)
        yield* reload
        yield* Stream.merge(fs.watch(folder), Stream.tick(WATCHED_POLL)).pipe(
          Stream.debounce("150 millis"),
          Stream.runForEach(() => reload),
          Effect.catchCause(() => Effect.void),
        )
        yield* Effect.sleep(FOLDER_POLL)
      })
      yield* Effect.forever(watchOnce).pipe(Effect.forkScoped)
      yield* schemas.changes.pipe(
        Stream.runForEach(() => reload),
        Effect.forkScoped,
      )

      const current = SubscriptionRef.get(state)
      const get = Effect.fn("agents.AgentStore.get")(function* (name: string) {
        return (yield* current).find((one) => one.name === name)
      })

      const write = (file: string, text: string) =>
        Effect.gen(function* () {
          yield* fs.makeDirectory(folder, { recursive: true })
          yield* writeAtomically(file, text)
        }).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.mapError(
            (cause) =>
              new Refused({
                message: AgentMessages.text("refused.write", { reason: cause.message }),
              }),
          ),
        )

      const save = Effect.fn("agents.AgentStore.save")(function* (
        document: AgentDocument,
        previous: string | null,
        base: string | null,
      ) {
        return yield* lock.withPermits(1)(
          Effect.gen(function* () {
            const issues = agentIssues(document)
            if (issues.length > 0) {
              return yield* new Refused({ message: AgentMessages.text("refused.invalid"), issues })
            }
            const all = yield* readAll
            const before = previous === null ? undefined : all.find((one) => one.name === previous)
            if (previous !== null && before === undefined) {
              return yield* new Refused({
                message: AgentMessages.text("refused.unknown", { name: previous }),
              })
            }
            if (before !== undefined && base !== null && before.digest !== base) {
              return yield* new Refused({ message: AgentMessages.text("refused.changed") })
            }
            if (document.name !== previous && all.some((one) => one.name === document.name)) {
              return yield* new Refused({
                message: AgentMessages.text("refused.invalid"),
                issues: [
                  issueOf(AgentMessages.text("issue.nameTaken", { name: document.name }), "name"),
                ],
              })
            }
            const file = fileOf(document.name)
            yield* write(file, textOf(document))
            if (previous !== null && previous !== document.name) {
              yield* fs.remove(fileOf(previous)).pipe(Effect.ignore)
            }
            const after = yield* readAll
            yield* SubscriptionRef.set(state, after)
            const saved = after.find((one) => one.name === document.name)
            return (
              saved ??
              entryOf(document.name, textOf(document), file, Date.now(), yield* schemas.now)
            )
          }),
        )
      })

      // Only a file of the folder: an agent the store lists (a file whose name breaks the pattern,
      // written by hand, stays deletable), never a path that leaves the folder.
      const removable = (name: string, all: ReadonlyArray<AgentEntry>) =>
        path.basename(name) === name &&
        !name.startsWith(".") &&
        path.dirname(path.resolve(fileOf(name))) === path.resolve(folder) &&
        all.some((one) => one.name === name)

      const remove = Effect.fn("agents.AgentStore.remove")(function* (name: string) {
        yield* lock.withPermits(1)(
          Effect.gen(function* () {
            const all = yield* readAll
            if (!removable(name, all)) {
              return yield* new Refused({
                message: AgentMessages.text("refused.unknown", { name }),
              })
            }
            yield* fs
              .remove(fileOf(name))
              .pipe(
                Effect.mapError(
                  () => new Refused({ message: AgentMessages.text("refused.unknown", { name }) }),
                ),
              )
            yield* Effect.flatMap(readAll, (all) => SubscriptionRef.set(state, all))
          }),
        )
      })

      return AgentStore.of({
        folder,
        schemas,
        entries: SubscriptionRef.changes(state),
        current,
        refresh: reload,
        get,
        save,
        remove,
      })
    }),
  )
}
