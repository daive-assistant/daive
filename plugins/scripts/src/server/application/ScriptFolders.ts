import { type Issue, isUnderWay, Refused } from "@daive/sdk/contracts"
import { Catalog, DRAFT_DAIVE_FOLDER, Sessions } from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Path } from "effect"
import { ScriptMessages } from "../../messages.ts"
import { type MyScript, myScriptOf } from "../../shared/myScript.ts"
import { SCRIPT_FILE, SCRIPT_PROGRAM } from "../../shared/script.ts"
import { isAuthorOf } from "../domain/authors.ts"
import { FOREIGN_HASH } from "../domain/scriptFolder.ts"
import { type FolderProblem, makeCheckFolder } from "./checkFolder.ts"
import { functionsNow, withWritesIssues } from "./declaredWrites.ts"
import { EditorFiles } from "./EditorFiles.ts"
import { readScriptFolder, Scripts } from "./Scripts.ts"

/** The hashes of what a folder holds that cannot be copied file by file. */
const NOT_COPIED: ReadonlyArray<string> = [
  FOREIGN_HASH.link,
  FOREIGN_HASH.packages,
  "unread",
  "deep",
]

/** A script written in another plugin's folder, read as a script's. */
export interface ScriptElsewhere {
  /** What it would be once saved; never approved. Its name is not its own yet. */
  readonly script: MyScript
  readonly code: string
  /** Its other files, by path. */
  readonly others: ReadonlyArray<string>
}

/**
 * The scripts written beside something else, for the plugins that depend on Scripts and make a
 * script with a thing of their own (a page): read where it is written, then put among my scripts on
 * my save. It approves nothing and starts nothing: a script it puts asks as one a `git pull` brings,
 * until I launch it.
 */
export class ScriptFolders extends Context.Service<
  ScriptFolders,
  {
    readonly read: (folder: string) => Effect.Effect<ScriptElsewhere>
    /** What is wrong in it, in English, for the author that writes it. */
    readonly check: (folder: string) => Effect.Effect<ReadonlyArray<FolderProblem>>
    /**
     * Copies my script `name` in `folder`, to work on it: the digest it had, which `put` takes as
     * its `base`. Refused for one that holds what cannot be copied (a link, packages).
     */
    readonly copy: (name: string, folder: string) => Effect.Effect<string, Refused>
    /** What saving under `name` would be refused for, if anything; `base` as `put` takes it. */
    readonly refusal: (
      name: string,
      folder: string,
      base: string | null,
    ) => Effect.Effect<Refused | null>
    /**
     * Saves what `folder` holds as my script `name`, `folder` left as it is: a new one with
     * `base: null`, else over the script read as `base`, refused when it changed since, or while
     * Claude writes in it.
     */
    readonly put: (
      name: string,
      folder: string,
      base: string | null,
    ) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-scripts/ScriptFolders") {
  static readonly layer = Layer.effect(
    ScriptFolders,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const scripts = yield* Scripts
      const catalog = yield* Catalog
      const sessions = yield* Sessions
      const editorFiles = yield* EditorFiles
      const checkFolder = makeCheckFolder({ fs, path, scripts, editorFiles, catalog })

      const readIn = (folder: string, name = "draft") =>
        Effect.flatMap(scripts.schemas.now, (schemas) =>
          readScriptFolder(fs, path, name, folder, schemas, [DRAFT_DAIVE_FOLDER]),
        )

      const read = Effect.fn("scripts.ScriptFolders.read")(function* (folder: string) {
        const found = yield* readIn(folder)
        const functions = yield* functionsNow(catalog)
        return {
          script: myScriptOf(withWritesIssues(found.script, functions), functions, false),
          code: found.source.code,
          others: found.fingerprints
            .map((one) => one.path)
            .filter((one) => one !== SCRIPT_FILE && one !== SCRIPT_PROGRAM),
        }
      })

      const copy = Effect.fn("scripts.ScriptFolders.copy")(function* (
        name: string,
        folder: string,
      ) {
        const from = yield* scripts.folderOf(name)
        const { script, fingerprints } = yield* scripts.reading(name)
        const foreign = fingerprints.find((one) => NOT_COPIED.includes(one.hash))
        if (foreign !== undefined) {
          return yield* new Refused({
            message: ScriptMessages.text("refused.notCopied", { name, path: foreign.path }),
          })
        }
        yield* Effect.forEach(fingerprints, (one) => {
          const to = path.join(folder, one.path)
          return Effect.andThen(
            fs.makeDirectory(path.dirname(to), { recursive: true }),
            fs.copyFile(path.join(from, one.path), to),
          )
        }).pipe(
          Effect.mapError(
            (error) =>
              new Refused({
                message: ScriptMessages.text("refused.writeFailed", { reason: error.message }),
              }),
          ),
        )
        return script.digest
      })

      const refusal = Effect.fn("scripts.ScriptFolders.refusal")(function* (
        name: string,
        folder: string,
        base: string | null,
      ) {
        const no = (
          message: ReturnType<typeof ScriptMessages.text>,
          issues?: ReadonlyArray<Issue>,
        ) => new Refused(issues === undefined ? { message } : { message, issues })
        const { script } = yield* readIn(folder, name)
        const { issues } = withWritesIssues(script, yield* functionsNow(catalog))
        if (issues.length > 0) return no(ScriptMessages.text("refused.saveRefused"), issues)
        const held = yield* scripts.get(name).pipe(Effect.orElseSucceed(() => null))
        if (base === null) {
          return held === null ? null : no(ScriptMessages.text("refused.nameTaken", { name }))
        }
        if (held === null) return no(ScriptMessages.text("refused.unknown", { name }))
        if (held.digest !== base) return no(ScriptMessages.text("refused.changedOnDisk"))
        const writing = (yield* sessions.list).some(
          (one) => isAuthorOf(one, name) && isUnderWay(one.status),
        )
        return writing ? no(ScriptMessages.text("refused.authorBusy")) : null
      })

      return ScriptFolders.of({
        read,
        check: Effect.fn("scripts.ScriptFolders.check")(function* (folder: string) {
          return (yield* checkFolder(folder, null)).problems
        }),
        copy,
        refusal,
        put: Effect.fn("scripts.ScriptFolders.put")(function* (
          name: string,
          folder: string,
          base: string | null,
        ) {
          const refused = yield* refusal(name, folder, base)
          if (refused !== null) return yield* refused
          const { source } = yield* readIn(folder, name)
          yield* scripts.save({
            previous: base === null ? null : name,
            name,
            file: source.file,
            code: source.code,
            base,
            force: false,
            from: { folder, aside: [DRAFT_DAIVE_FOLDER], keep: true },
          })
        }),
      })
    }),
  )
}
