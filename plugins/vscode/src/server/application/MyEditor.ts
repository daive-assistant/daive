import { Refused } from "@daive/sdk/contracts"
import { PluginFiles } from "@daive/sdk/server"
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Path,
  Schema,
  type Stream,
  SubscriptionRef,
} from "effect"
import { VsCodeMessages } from "../../messages.ts"
import type { OpenAt } from "../../shared/index.ts"
import { locate } from "../domain/locate.ts"
import { type FoundProgram, Programs } from "../ports/Programs.ts"
import { CompanionPackage } from "./CompanionPackage.ts"
import { Companions } from "./Companions.ts"

/**
 * `mine.json`: where and when my settings were copied (step 6), and the hash of the extension
 * added to my editor.
 */
export const Mine = Schema.Struct({
  version: Schema.Literal(1),
  from: Schema.NullOr(Schema.String),
  at: Schema.NullOr(Schema.Number),
  companion: Schema.NullOr(Schema.String),
})
export type Mine = typeof Mine.Type

export const MINE_FILE = {
  schema: Mine,
  version: 1,
  empty: { version: 1, from: null, at: null, companion: null },
} as const

/** The most of a file read from the disk to find where an edit's text is. */
export const LOCATE_AT_MOST = 2 * 1024 * 1024

/** A control character: never in a folder or a file handed to a program. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: what it refuses
const CONTROL = /[\u0000-\u001f\u007f]/

/** The arguments `code` is given: the folder, then the file at its line and column. Pure. */
export const windowArgsOf = (
  folder: string,
  file: string,
  line: number,
  column: number,
): ReadonlyArray<string> => [folder, "-g", `${file}:${line}:${column}`]

/** A folder to open, resolved, and where in it: the file absolute, its line and column known. */
export interface Planned {
  readonly root: string
  readonly shown: OpenAt | null
}

/** My own window of VS Code: the folder, at the right line. */
export class MyEditor extends Context.Service<
  MyEditor,
  {
    /**
     * Opens `folder` in `program`, on `at` when given: its line, else the line where its `find`
     * is on the disk, else 1. Refused for a folder that is not absolute, not a folder or holds a
     * control character, and for a file outside the folder.
     */
    readonly open: (
      program: FoundProgram,
      folder: string,
      at: OpenAt | null,
    ) => Effect.Effect<void, Refused>
    /**
     * `folder` resolved, and `at` with its file made absolute and its line found (its own, else
     * where its `find` is on the disk, else 1): what any window opens. Refused as `open` is.
     */
    readonly plan: (folder: string, at: OpenAt | null) => Effect.Effect<Planned, Refused>
    /** Adds the Daive extension to `program`: `--install-extension <vsix> --force`. */
    readonly addCompanion: (program: FoundProgram) => Effect.Effect<void, Refused>
    /** The hash of the extension added to my editor, `null` before; then at every change. */
    readonly added: Stream.Stream<string | null>
  }
>()("vscode/MyEditor") {
  static readonly layer = Layer.effect(
    MyEditor,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const programs = yield* Programs
      const companions = yield* Companions
      const companion = yield* CompanionPackage
      const mine = yield* (yield* PluginFiles).file("mine.json", MINE_FILE).pipe(Effect.orDie)
      const added = yield* SubscriptionRef.make((yield* mine.read).companion)
      /** What every program is started with: where this Daive's rendezvous is. */
      const env = { DAIVE_COMPANION_DIR: companions.rendezvous }

      /** The line `at` points to in `file`: its own, else where its `find` is once, else 1. */
      const lineOf = (file: string, at: OpenAt) =>
        Effect.gen(function* () {
          if (at.line !== null) return at.line
          if (at.find === null) return 1
          const info = yield* fs.stat(file)
          if (info.type !== "File" || Number(info.size) > LOCATE_AT_MOST) return 1
          return locate(yield* fs.readFileString(file), at.find) ?? 1
        }).pipe(Effect.orElseSucceed(() => 1))

      const plan = Effect.fn("vscode.MyEditor.plan")(function* (folder: string, at: OpenAt | null) {
        if (!path.isAbsolute(folder) || CONTROL.test(folder)) {
          return yield* new Refused({
            message: VsCodeMessages.text("refused.notAFolder", { path: folder }),
          })
        }
        const kind = yield* fs.stat(folder).pipe(
          Effect.map((info) => info.type),
          Effect.orElseSucceed(() => null),
        )
        if (kind === null)
          return yield* new Refused({
            message: VsCodeMessages.text("refused.gone", { path: folder }),
          })
        if (kind !== "Directory")
          return yield* new Refused({
            message: VsCodeMessages.text("refused.notAFolder", { path: folder }),
          })
        const root = path.resolve(folder)
        const shown: OpenAt | null =
          at === null
            ? null
            : yield* Effect.gen(function* () {
                const file = path.resolve(root, at.file)
                const inside = path.relative(root, file)
                if (
                  CONTROL.test(at.file) ||
                  inside === "" ||
                  inside === ".." ||
                  inside.startsWith(`..${path.sep}`) ||
                  path.isAbsolute(inside)
                ) {
                  return yield* new Refused({
                    message: VsCodeMessages.text("refused.outside", { file: at.file }),
                  })
                }
                const line = yield* lineOf(file, at)
                const column = at.column ?? 1
                return { ...at, file, line, column }
              })
        return { root, shown }
      })

      return MyEditor.of({
        plan,
        open: Effect.fn("vscode.MyEditor.open")(function* (program, folder, at) {
          const { root, shown } = yield* plan(folder, at)
          const args =
            shown === null
              ? [root]
              : windowArgsOf(root, shown.file, shown.line ?? 1, shown.column ?? 1)
          if (!(yield* programs.run(program, args, env))) {
            return yield* new Refused({
              message: VsCodeMessages.text("refused.failed", { program: program.program }),
            })
          }
          // The extension, when it holds the folder, shows the lines, a comparison, or where they went.
          if (shown !== null) yield* companions.open(root, shown, true)
        }),
        addCompanion: Effect.fn("vscode.MyEditor.addCompanion")(function* (program) {
          const vsix = yield* companion.vsix
          const { hash } = yield* companion.package
          if (!(yield* programs.run(program, ["--install-extension", vsix, "--force"], env))) {
            return yield* new Refused({
              message: VsCodeMessages.text("refused.companionFailed", { program: program.program }),
            })
          }
          yield* mine.update((value) => ({ ...value, companion: hash }))
          yield* SubscriptionRef.set(added, hash)
        }),
        added: SubscriptionRef.changes(added),
      })
    }),
  )
}
