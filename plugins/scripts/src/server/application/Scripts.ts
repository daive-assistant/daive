import {
  followSpecs,
  type Issue,
  importedNames,
  issueOf,
  type NamedSchema,
  Refused,
  type Text,
  variableImportsOf,
} from "@daive/sdk/contracts"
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
  Path,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { ScriptMessages } from "../../messages.ts"
import type { FileFingerprint } from "../../shared/folderDigest.ts"
import type { ScriptSource } from "../../shared/rpcs.ts"
import {
  emptyScriptFile,
  isScriptName,
  RESERVED_SCRIPT_MODULES,
  SCRIPT_FILE,
  SCRIPT_PROGRAM,
  type ScriptFile,
  type ScriptInfo,
  scriptModuleOf,
  TSCONFIG_FILE,
} from "../../shared/script.ts"
import {
  FOREIGN_HASH,
  foreignEntriesOf,
  readScriptJson,
  scriptJsonOf,
  tsconfigToWrite,
} from "../domain/scriptFolder.ts"
import { missingFileReason, scriptIssues, unreadableIssues } from "../domain/scriptIssues.ts"
import { digestOfFingerprints, folderFilesOf, folderReadingOf } from "./folderFiles.ts"

/** What `SaveScript` sends. */
export interface SaveScriptInput {
  /** The name it had, when renamed; `null` for a new script. */
  readonly previous: string | null
  readonly name: string
  readonly file: ScriptFile
  readonly code: string
  /** The digest the editor started from; a different one on disk refuses unless `force`. */
  readonly base: string | null
  readonly force: boolean
  /**
   * A folder as it stands elsewhere (a draft's), whose `script.json` and `script.ts` are then
   * written from `file` and `code`. For a new script, it is moved whole to be the script's (copied
   * with `keep`, which leaves it there). For one there already, a copy to put back: the script's
   * folder then holds its files, and no other but its `tsconfig.json`; it stays where it is.
   * `aside`: the names of its root that are not the script's, which go.
   */
  readonly from?: {
    readonly folder: string
    readonly aside: ReadonlyArray<string>
    readonly keep?: true
  }
}

/**
 * How often the folder is read again when the watcher misses a change, or cannot watch; and how
 * often a scripts' folder that is not there yet is looked for.
 */
const POLL_EVERY = "3 seconds"

/**
 * A script and the fingerprint of each file of its folder, from one reading of it: `script.file` is
 * what the fingerprinted `script.json` says, and `script.digest` is the digest of `fingerprints`.
 */
export interface ScriptReading {
  readonly script: ScriptInfo
  readonly fingerprints: ReadonlyArray<FileFingerprint>
}

/** The files of a folder a script may run: those read for the variables they import. */
const isCodePath = (path: string): boolean => /\.[cm]?[jt]s$/.test(path)

/** What `code` imports from the plugins' modules (`ScriptInfo.uses`). */
const usesOf = (code: string): ReadonlyArray<string> =>
  [...new Set([...code.matchAll(PLUGIN_MODULE)].map(([, plugin = ""]) => plugin))].flatMap(
    (plugin) =>
      RESERVED_SCRIPT_MODULES.includes(plugin)
        ? []
        : importedNames(code, scriptModuleOf(plugin)).map((name) => `${plugin}.${name}`),
  )
const PLUGIN_MODULE = /["']daive:([a-z][a-z0-9-]*)["']/g

/** One script's folder, read. */
export interface ScriptFolder extends ScriptReading {
  readonly source: ScriptSource
  /** `script.json` as written, unknown keys included; `{}` when unreadable. */
  readonly raw: Readonly<Record<string, unknown>>
  /** The texts `source` was read from, as they were; `null` for a file that could not be read. */
  readonly texts: { readonly file: string | null; readonly code: string | null }
}

/**
 * The folder `dir` read as the script `name`, in one reading: its `script.json` and `script.ts` as
 * fingerprinted, its issues and its digest, each schema its inputs and outputs refer to as it is in
 * `schemas`. A link is never followed for what is judged: it is an
 * issue, and its text only shown. `aside`: names of its root that are not the script's (a draft's
 * own files).
 */
export const readScriptFolder = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  name: string,
  dir: string,
  schemas: ReadonlyArray<NamedSchema>,
  aside: ReadonlyArray<string> = [],
): Effect.Effect<ScriptFolder> =>
  Effect.gen(function* () {
    const { readText, isFile } = folderFilesOf(fs)
    const { fingerprints, texts } = yield* folderReadingOf(
      fs,
      path,
      dir,
      (file) => file === SCRIPT_FILE || isCodePath(file),
      aside,
    )
    const textOf = (file: string) =>
      fingerprints.some((one) => one.path === file && one.hash === FOREIGN_HASH.link)
        ? readText(path.join(dir, file))
        : Effect.succeed(texts.get(file) ?? null)
    const hasProgram = yield* isFile(path.join(dir, SCRIPT_PROGRAM))
    const fileText = yield* textOf(SCRIPT_FILE)
    const read =
      fileText === null
        ? ({ _tag: "Unreadable", reason: missingFileReason() } as const)
        : readScriptJson(fileText)
    const written = read._tag === "Read" ? read.file : emptyScriptFile()
    const file: ScriptFile = {
      ...written,
      inputs: followSpecs(written.inputs, schemas),
      outputs: followSpecs(written.outputs, schemas),
    }
    const codeText = hasProgram ? yield* textOf(SCRIPT_PROGRAM) : null
    // From the very texts fingerprinted: what the code uses is what was judged.
    const imports = [...texts].flatMap(([file, text]) =>
      isCodePath(file) ? [variableImportsOf(text)] : [],
    )
    const variables = [...new Set(imports.flatMap((one) => one.names))]
    const uses = [
      ...new Set([...texts].flatMap(([file, text]) => (isCodePath(file) ? usesOf(text) : []))),
    ]
    const facts = {
      hasProgram,
      variablesWhole: imports.some((one) => one.otherwise),
      ...foreignEntriesOf(fingerprints),
    }
    const issues =
      read._tag === "Read" ? scriptIssues(name, file, facts) : unreadableIssues(read.reason, facts)
    const digest = digestOfFingerprints(fingerprints)
    const loaded: ScriptFolder = {
      script: {
        name,
        file,
        digest,
        issues,
        ...(variables.length === 0 ? {} : { variables }),
        ...(uses.length === 0 ? {} : { uses }),
      },
      source: { name, file, code: codeText ?? "", digest },
      raw: read._tag === "Read" ? read.raw : {},
      texts: { file: fileText, code: codeText },
      fingerprints,
    }
    return loaded
  })

const refused = (message: Text, issues?: ReadonlyArray<Issue>) =>
  new Refused(issues === undefined ? { message } : { message, issues })

/**
 * The scripts of the project, one folder each in the plugin's authored folder
 * (`<project>/scripts/<name>/`, in git with the project; under the home in a sandbox or a test):
 * `script.json` (version 1), `script.ts`, its committed `tsconfig.json`, and whatever else the
 * script imports. The folder is the truth: read at start, again on every change of the folder (an
 * edit by hand, in VS Code, a `git pull`) and after each save.
 *
 * A folder of a script's name is a script whatever is in it: a `script.json` that cannot be read or
 * a missing `script.ts` show as its issues, and a script with issues neither saves from the editor
 * nor launches. Its digest covers every file of its folder (`folderFingerprintsOf`), so that what a
 * save's `base` and an approval record is what would run. Saves are atomic per file and one at a
 * time; the other files of the folder stay. The scripts' folder is made by the first save.
 */
export class Scripts extends Context.Service<
  Scripts,
  {
    /** The scripts' folder (it may not exist yet). */
    readonly folder: string
    /** The named schemas the scripts follow. */
    readonly schemas: NamedSchemas
    /** Every script, by name, at once and then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<ScriptInfo>>
    /** Now, as last read. */
    readonly list: Effect.Effect<ReadonlyArray<ScriptInfo>>
    /** The script `name` as its folder is now, with its issues and digest. */
    readonly get: (name: string) => Effect.Effect<ScriptInfo, Refused>
    /** Its folder, where its program is read from; refused for a script that does not exist. */
    readonly folderOf: (name: string) => Effect.Effect<string, Refused>
    /** The script as its folder is now, with the fingerprints it was read with: what is judged. */
    readonly reading: (name: string) => Effect.Effect<ScriptReading, Refused>
    /** Definition, code and digest, as the editor opens it. */
    readonly source: (name: string) => Effect.Effect<ScriptSource, Refused>
    /** The issues `file` would have as the script `name` once saved (nothing written). */
    readonly check: (name: string, file: ScriptFile) => Effect.Effect<ReadonlyArray<Issue>>
    /** Refused with the issues by field; the `base` digest guard; the name checked first. */
    readonly save: (input: SaveScriptInput) => Effect.Effect<ScriptInfo, Refused>
    /** Deletes the script's folder. */
    readonly remove: (name: string) => Effect.Effect<void, Refused>
    /** Reads the folder again now (after a change the watcher has not seen yet). */
    readonly refresh: Effect.Effect<void>
  }
>()("@daive/plugin-scripts/Scripts") {
  static readonly layer = Layer.effect(
    Scripts,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const context = yield* PluginContext
      const root = context.authoredDirectory
      const schemas = yield* followNamedSchemas(yield* Catalog)
      const writing = yield* Semaphore.make(1)
      const { isFolder, readText, namesIn } = folderFilesOf(fs)

      /** Only a name of the pattern reaches a path: nothing leaves the scripts' folder. */
      const dirOf = (name: string) => path.join(root, name)

      // --- Reading -------------------------------------------------------------------------------

      const load = (name: string, dir: string) =>
        Effect.flatMap(schemas.now, (known) => readScriptFolder(fs, path, name, dir, known))

      /** The script `name`, read now; `null` when there is no such folder. */
      const loadOne = (name: string) =>
        Effect.gen(function* () {
          if (!isScriptName(name)) return null
          const dir = dirOf(name)
          if (!(yield* isFolder(dir))) return null
          return yield* load(name, dir)
        })

      const loadedOrUnknown = (name: string) =>
        Effect.flatMap(loadOne(name), (loaded) =>
          loaded === null
            ? Effect.fail(refused(ScriptMessages.text("refused.unknown", { name })))
            : Effect.succeed(loaded),
        )

      const readAll = Effect.gen(function* () {
        const names = (yield* namesIn(root)).filter(isScriptName)
        const loaded = yield* Effect.forEach(names, loadOne, { concurrency: 4 })
        return loaded.flatMap((one) => (one === null ? [] : [one.script]))
      })

      const listed = yield* SubscriptionRef.make<ReadonlyArray<ScriptInfo>>(yield* readAll)

      /** Sets the list when it changed: a read that finds the same folder tells nobody. */
      const reread = Effect.gen(function* () {
        const next = yield* readAll
        const before = yield* SubscriptionRef.get(listed)
        if (JSON.stringify(before) !== JSON.stringify(next)) {
          yield* SubscriptionRef.set(listed, next)
        }
      })

      // A change on disk, by hand or by another program: read again once it settles, and every
      // few seconds besides, for what a watcher misses. A folder that is not there yet (or goes,
      // a branch without it) is looked for again, then watched from a fresh read.
      const watchOnce = Effect.gen(function* () {
        if (!(yield* isFolder(root))) {
          yield* writing.withPermits(1)(reread)
          return yield* Effect.sleep(POLL_EVERY)
        }
        yield* writing.withPermits(1)(reread)
        yield* Stream.merge(
          fs.watch(root, { recursive: true }).pipe(Stream.as(undefined)),
          Stream.tick(POLL_EVERY),
        ).pipe(
          Stream.debounce("100 millis"),
          Stream.runForEach(() => writing.withPermits(1)(reread)),
          Effect.catchCause(() => Effect.void),
        )
        yield* Effect.sleep(POLL_EVERY)
      })
      yield* Effect.forever(watchOnce).pipe(Effect.forkScoped)
      yield* schemas.changes.pipe(
        Stream.runForEach(() => writing.withPermits(1)(reread)),
        Effect.forkScoped,
      )

      // --- Writing -------------------------------------------------------------------------------

      const writeFailed = (error: { readonly message: string }) =>
        refused(ScriptMessages.text("refused.writeFailed", { reason: error.message }))

      const writeText = (file: string, text: string) =>
        writeAtomically(file, text).pipe(Effect.provideService(FileSystem.FileSystem, fs))

      /**
       * Writes the script `name` in its folder: its program, then `script.json` with the keys the
       * person added kept, then its `tsconfig.json` when it has none or points at another
       * script's types (it was renamed). The other files of the folder stay.
       */
      const writeScript = (
        name: string,
        file: ScriptFile,
        code: string,
        raw: Readonly<Record<string, unknown>>,
      ) =>
        Effect.gen(function* () {
          const dir = dirOf(name)
          yield* fs.makeDirectory(dir, { recursive: true })
          yield* writeText(path.join(dir, SCRIPT_PROGRAM), code)
          yield* writeText(path.join(dir, SCRIPT_FILE), scriptJsonOf(file, raw))
          const tsconfig = path.join(dir, TSCONFIG_FILE)
          const next = tsconfigToWrite(name, yield* readText(tsconfig))
          if (next !== null) yield* writeText(tsconfig, next)
        }).pipe(Effect.mapError(writeFailed))

      /**
       * Moves the folder `from` to be the new script `name`'s, without what it sets aside: what its
       * `script.json` holds that Daive does not know, which a save keeps.
       */
      const adopt = (name: string, from: NonNullable<SaveScriptInput["from"]>) =>
        Effect.gen(function* () {
          const text = yield* readText(path.join(from.folder, SCRIPT_FILE))
          const read = text === null ? null : readScriptJson(text)
          const dir = dirOf(name)
          yield* fs.makeDirectory(root, { recursive: true })
          const copied = fs.copy(from.folder, dir)
          yield* from.keep === true
            ? copied
            : fs.rename(from.folder, dir).pipe(
                // Another disk (a home elsewhere): copied, then it goes.
                Effect.catch(() =>
                  Effect.andThen(copied, fs.remove(from.folder, { recursive: true })),
                ),
              )
          for (const entry of from.aside) {
            yield* fs.remove(path.join(dir, entry), { recursive: true, force: true })
          }
          return read?._tag === "Read" ? read.raw : {}
        }).pipe(Effect.mapError(writeFailed))

      /**
       * Makes the folder of the script `name`, read as `before`, hold the files of `from`: what its
       * `script.json` holds that Daive does not know, which a save keeps.
       */
      const putBack = (
        name: string,
        from: NonNullable<SaveScriptInput["from"]>,
        before: ReadonlyArray<FileFingerprint>,
      ) =>
        Effect.gen(function* () {
          const dir = dirOf(name)
          const { fingerprints } = yield* folderReadingOf(
            fs,
            path,
            from.folder,
            () => false,
            from.aside,
          )
          const held = new Map(before.map((one) => [one.path, one.hash]))
          const kept = new Set(fingerprints.map((one) => one.path))
          for (const one of fingerprints) {
            if (held.get(one.path) === one.hash) continue
            const to = path.join(dir, one.path)
            yield* fs.makeDirectory(path.dirname(to), { recursive: true })
            yield* fs.copyFile(path.join(from.folder, one.path), to)
          }
          for (const one of before) {
            if (kept.has(one.path) || one.path === TSCONFIG_FILE) continue
            yield* fs.remove(path.join(dir, one.path), { force: true })
          }
          const text = yield* readText(path.join(from.folder, SCRIPT_FILE))
          const read = text === null ? null : readScriptJson(text)
          return read?._tag === "Read" ? read.raw : {}
        }).pipe(Effect.mapError(writeFailed))

      const save = Effect.fn("scripts.Scripts.save")(function* (input: SaveScriptInput) {
        return yield* writing.withPermits(1)(
          Effect.gen(function* () {
            const { name, file, code, base, force, previous } = input
            if (previous !== null && !isScriptName(previous)) {
              return yield* refused(ScriptMessages.text("refused.unknown", { name: previous }))
            }
            // A name off the pattern touches nothing on disk: its issue refuses it here.
            const issues = scriptIssues(name, file, { hasProgram: true })
            if (issues.length > 0) {
              return yield* refused(ScriptMessages.text("refused.saveRefused"), issues)
            }
            const existing = previous === null ? null : yield* loadOne(previous)
            if (previous !== null && existing === null) {
              return yield* refused(ScriptMessages.text("refused.unknown", { name: previous }))
            }
            const renamed = previous !== null && previous !== name
            if (
              (previous === null || renamed) &&
              (yield* fs.exists(dirOf(name)).pipe(Effect.orElseSucceed(() => true)))
            ) {
              const taken = ScriptMessages.text("refused.nameTaken", { name })
              return yield* refused(taken, [issueOf(taken, "name")])
            }
            if (existing !== null && !force && existing.script.digest !== base) {
              return yield* refused(ScriptMessages.text("refused.changedOnDisk"))
            }
            if (renamed && previous !== null) {
              yield* fs.rename(dirOf(previous), dirOf(name)).pipe(Effect.mapError(writeFailed))
            }
            const raw =
              input.from === undefined
                ? (existing?.raw ?? {})
                : existing === null
                  ? yield* adopt(name, input.from)
                  : yield* putBack(name, input.from, existing.fingerprints)
            yield* writeScript(name, file, code, raw)
            yield* reread
            return (yield* loadedOrUnknown(name)).script
          }),
        )
      })

      const remove = Effect.fn("scripts.Scripts.remove")(function* (name: string) {
        yield* writing.withPermits(1)(
          Effect.gen(function* () {
            yield* loadedOrUnknown(name)
            yield* fs.remove(dirOf(name), { recursive: true }).pipe(Effect.mapError(writeFailed))
            yield* reread
          }),
        )
      })

      return Scripts.of({
        folder: root,
        schemas,
        changes: SubscriptionRef.changes(listed),
        list: SubscriptionRef.get(listed),
        get: Effect.fn("scripts.Scripts.get")(function* (name: string) {
          return (yield* loadedOrUnknown(name)).script
        }),
        folderOf: Effect.fn("scripts.Scripts.folderOf")(function* (name: string) {
          yield* loadedOrUnknown(name)
          return dirOf(name)
        }),
        reading: Effect.fn("scripts.Scripts.reading")(function* (name: string) {
          const { script, fingerprints } = yield* loadedOrUnknown(name)
          return { script, fingerprints }
        }),
        source: Effect.fn("scripts.Scripts.source")(function* (name: string) {
          return (yield* loadedOrUnknown(name)).source
        }),
        check: Effect.fn("scripts.Scripts.check")(function* (name: string, file: ScriptFile) {
          return yield* Effect.succeed(scriptIssues(name, file, { hasProgram: true }))
        }),
        save,
        remove,
        refresh: writing.withPermits(1)(reread),
      })
    }),
  )
}
