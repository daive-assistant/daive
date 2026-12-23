import { type Catalog, DRAFT_DAIVE_FOLDER } from "@daive/sdk/server"
import { Effect, type FileSystem, type Path } from "effect"
import { englishReader } from "../domain/calls.ts"
import { FOREIGN_HASH } from "../domain/scriptFolder.ts"
import { functionsNow, withWritesIssues } from "./declaredWrites.ts"
import { type EditorFiles, RUNTIME_MODULE_FILES } from "./EditorFiles.ts"
import { readScriptFolder, type Scripts } from "./Scripts.ts"
import {
  daiveImportsOf,
  isTypeScriptPath,
  syntaxProblem,
  unknownModuleProblem,
} from "./scriptCheck.ts"
import { variablesNow } from "./variables.ts"

/** A problem of a script as a model reads it, in English. */
export interface FolderProblem {
  readonly at?: string
  readonly path?: string
  readonly message: string
}

/**
 * What is wrong in a script's folder as it is now, without running it, for the author that writes
 * it: the issues of its `script.json`, the variables the project lacks, the syntax of each
 * TypeScript file and the modules it imports that this Daive does not give. `name`: `null` for a
 * draft, which has none yet.
 */
export const makeCheckFolder = (services: {
  readonly fs: FileSystem.FileSystem
  readonly path: Path.Path
  readonly scripts: Scripts["Service"]
  readonly editorFiles: EditorFiles["Service"]
  readonly catalog: Catalog["Service"]
}) => {
  const { fs, path, scripts, editorFiles, catalog } = services
  const english = englishReader()
  return (
    folder: string,
    name: string | null,
  ): Effect.Effect<{
    readonly files: ReadonlyArray<string>
    readonly problems: ReadonlyArray<FolderProblem>
  }> =>
    Effect.gen(function* () {
      // A draft has no name yet: read under one of the pattern, its name holds no issue.
      const read = yield* readScriptFolder(
        fs,
        path,
        name ?? "draft",
        folder,
        yield* scripts.schemas.now,
        name === null ? [DRAFT_DAIVE_FOLDER] : [],
      )
      const checked = withWritesIssues(read.script, yield* functionsNow(catalog))
      const known = [
        ...Object.keys(RUNTIME_MODULE_FILES),
        ...Object.keys(yield* editorFiles.modules),
      ]
      const problems: Array<FolderProblem> = checked.issues.map((issue) => ({
        ...(issue.at === undefined ? {} : { at: issue.at }),
        message: english.issueEnglish(issue),
      }))
      const variables = yield* variablesNow(catalog)
      for (const one of read.script.variables ?? []) {
        if (variables.some((variable) => variable.name === one)) continue
        problems.push({
          message: `The project has no variable ${one}. Variables: ${variables.map((variable) => variable.name).join(", ") || "none"}.`,
        })
      }
      for (const one of read.fingerprints) {
        if (!isTypeScriptPath(one.path) || one.hash === FOREIGN_HASH.link) continue
        const code = yield* fs
          .readFileString(path.join(folder, one.path))
          .pipe(Effect.orElseSucceed(() => null))
        if (code === null) continue
        const syntax = syntaxProblem(code)
        if (syntax !== null) problems.push({ path: one.path, message: syntax })
        for (const specifier of daiveImportsOf(code)) {
          const unknown = unknownModuleProblem(specifier, known)
          if (unknown !== null) problems.push({ path: one.path, message: unknown })
        }
      }
      return { files: read.fingerprints.map((one) => one.path), problems }
    })
}
