import { Refused } from "@daive/sdk/contracts"
import { Catalog, makeAuthoredFiles, writeAtomically } from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Option, Path, Stream } from "effect"
import { WorkflowsMessages } from "../../messages.ts"
import { DOCUMENT_VERSION, printDocument, WorkflowDocument } from "../../shared/document.ts"
import { defsChanges, NAME, type WorkflowDef, type WorkflowFile } from "../domain/defs.ts"

/**
 * The workflows of the project, one JSON file each in the plugin's authored folder
 * (`<project>/workflows/<name>.json`, in git with the project): the file is the truth. Read at
 * start and again on every change of the folder (an edit by hand, by Claude, a `git pull`), and
 * checked against the catalog of now, again whenever it changes (`defsOf`).
 */
export class WorkflowFiles extends Context.Service<
  WorkflowFiles,
  {
    /** The folder of the workflows' files (it may not exist yet). */
    readonly folder: string
    /** The files of the folder, read, at once and then whenever one changes. */
    readonly files: Stream.Stream<ReadonlyArray<WorkflowFile>>
    /** Every workflow, by name, at once and then whenever it changes. */
    readonly defs: Stream.Stream<ReadonlyArray<WorkflowDef>>
    /** Reads the folder again now (after a change the watcher has not seen yet). */
    readonly refresh: Effect.Effect<void>
    /** The workflow `name` as it is now; `undefined` when there is no such file. */
    readonly get: (name: string) => Effect.Effect<WorkflowDef | undefined>
    /**
     * Writes `<name>.json` (`printDocument`'s bytes): refused when the name cannot name a file of
     * the folder, or when a file there cannot be read (it is never written over).
     */
    readonly save: (name: string, document: WorkflowDocument) => Effect.Effect<void, Refused>
    /** Removes `<name>.json`: refused when there is none, or when it cannot be read. */
    readonly remove: (name: string) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-workflows/WorkflowFiles") {
  static readonly layer = Layer.effect(
    WorkflowFiles,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const catalog = yield* Catalog
      const authored = yield* makeAuthoredFiles({
        schema: WorkflowDocument,
        version: DOCUMENT_VERSION,
      })

      const updatedAt = (file: string) =>
        fs.stat(file).pipe(
          Effect.map((info) =>
            Option.match(info.mtime, { onNone: () => 0, onSome: (date) => date.getTime() }),
          ),
          Effect.orElseSucceed(() => 0),
        )

      const files: Stream.Stream<ReadonlyArray<WorkflowFile>> = authored.changes.pipe(
        Stream.mapEffect((folder) =>
          Effect.gen(function* () {
            const read: Array<WorkflowFile> = []
            for (const one of folder.files) {
              read.push({
                name: one.id,
                file: one.file,
                digest: one.digest,
                updatedAt: yield* updatedAt(one.file),
                document: one.value,
                unreadable: null,
              })
            }
            for (const one of folder.unreadable) {
              read.push({
                name: one.id,
                file: one.file,
                digest: "",
                updatedAt: yield* updatedAt(one.file),
                document: null,
                unreadable: one.reason,
              })
            }
            return read.toSorted((a, b) => a.name.localeCompare(b.name))
          }),
        ),
      )

      const defs = defsChanges(files, catalog.changes)

      const get = Effect.fn("workflows.WorkflowFiles.get")(function* (name: string) {
        const all = Option.getOrElse(yield* Stream.runHead(defs), () => [])
        return all.find((one) => one.entry.name === name)
      })

      const remove = Effect.fn("workflows.WorkflowFiles.remove")(function* (name: string) {
        // Only a file of the folder, never a path that leaves it.
        if (path.basename(name) !== name || name.startsWith(".")) {
          return yield* new Refused({
            message: WorkflowsMessages.text("refused.unknown", { name }),
          })
        }
        yield* authored.remove(name).pipe(
          Effect.mapError(
            (refused) =>
              new Refused({
                message:
                  refused.reason === "missing"
                    ? WorkflowsMessages.text("refused.unknown", { name })
                    : WorkflowsMessages.text("refused.remove", { reason: refused.detail }),
              }),
          ),
        )
      })

      const save = Effect.fn("workflows.WorkflowFiles.save")(function* (
        name: string,
        document: WorkflowDocument,
      ) {
        const refused = (reason: string) =>
          new Refused({ message: WorkflowsMessages.text("refused.save", { reason }) })
        if (!NAME.test(name)) {
          return yield* new Refused({ message: WorkflowsMessages.text("refused.name", { name }) })
        }
        const file = path.join(authored.folder, `${name}.json`)
        // A file there that cannot be read is never written over.
        const now = yield* authored.current
        if (now.unreadable.some((one) => one.file === file)) {
          return yield* refused(`${name}.json cannot be read`)
        }
        // `printDocument`'s bytes, always the same for the same document: the diff shows the sense.
        yield* fs.makeDirectory(authored.folder, { recursive: true }).pipe(
          Effect.andThen(writeAtomically(file, printDocument(document))),
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.mapError((error) => refused(error.message)),
        )
        yield* authored.current
      })

      return WorkflowFiles.of({
        folder: authored.folder,
        files,
        defs,
        refresh: Effect.asVoid(authored.current),
        get,
        save,
        remove,
      })
    }),
  )
}
