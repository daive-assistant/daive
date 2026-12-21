import { Refused } from "@daive/sdk/contracts"
import { Context, Effect, FileSystem, Layer, Path } from "effect"
import { VsCodeMessages } from "../../messages.ts"
import type { OpenAt } from "../../shared/index.ts"
import { locate } from "../domain/locate.ts"
import { type FoundProgram, Programs } from "../ports/Programs.ts"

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
  }
>()("vscode/MyEditor") {
  static readonly layer = Layer.effect(
    MyEditor,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const programs = yield* Programs

      /** The line `at` points to in `file`: its own, else where its `find` is once, else 1. */
      const lineOf = (file: string, at: OpenAt) =>
        Effect.gen(function* () {
          if (at.line !== null) return at.line
          if (at.find === null) return 1
          const info = yield* fs.stat(file)
          if (info.type !== "File" || Number(info.size) > LOCATE_AT_MOST) return 1
          return locate(yield* fs.readFileString(file), at.find) ?? 1
        }).pipe(Effect.orElseSucceed(() => 1))

      return MyEditor.of({
        open: Effect.fn("vscode.MyEditor.open")(function* (program, folder, at) {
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
          const args =
            at === null
              ? [root]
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
                  return windowArgsOf(root, file, yield* lineOf(file, at), at.column ?? 1)
                })
          if (!(yield* programs.run(program, args))) {
            return yield* new Refused({
              message: VsCodeMessages.text("refused.failed", { program: program.program }),
            })
          }
        }),
      })
    }),
  )
}
