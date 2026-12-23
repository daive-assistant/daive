import type { MyScript } from "@daive/plugin-scripts/shared"
import type { Issue, Refused } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { dataIssues } from "../../shared/issues.ts"
import type { Problem } from "../../shared/rpcs.ts"
import type { Compiled } from "./Compiler.ts"
import type { TemplateFolder } from "./folder.ts"

const problemsOf = (issues: ReadonlyArray<Issue>) =>
  issues.map((issue) => ({
    at: issue.at ?? null,
    code: issue.code,
    ...(issue.params === undefined ? {} : { params: issue.params }),
  }))

/** What is wrong in a template's folder, as its author reads it. */
export interface TemplateCheck {
  /** Its code compiles; absent for a Markdown text, which has none. */
  readonly compiles?: boolean
  readonly code?: ReadonlyArray<Problem>
  readonly problems: ReturnType<typeof problemsOf>
}

/**
 * What is wrong with `folder`, given my scripts of now: its files, its data, and its code, compiled
 * by `preview` as the preview does (what others are shown moves by the person's hand alone).
 */
export const checkFolder = (
  folder: TemplateFolder,
  scripts: ReadonlyArray<MyScript>,
  preview: (folder: TemplateFolder) => Effect.Effect<Compiled, Refused>,
): Effect.Effect<TemplateCheck, Refused> =>
  Effect.gen(function* () {
    const problems = problemsOf(
      folder.file === null
        ? folder.issues
        : [...folder.issues, ...dataIssues(folder.file, scripts, folder.text)],
    )
    // A text has nothing to compile: what is wrong in it is among its problems.
    if (folder.text !== null) return { problems }
    const { compilation } = yield* preview(folder)
    return {
      compiles: compilation._tag === "Compiled",
      code: compilation._tag === "Failed" ? compilation.problems : [],
      problems,
    }
  })
