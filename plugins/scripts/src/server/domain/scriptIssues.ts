import { type Issue, issueOf, type Text } from "@daive/sdk/contracts"
import { ScriptMessages } from "../../messages.ts"
import { scriptFileIssues } from "../../shared/issues.ts"
import { SCRIPT_PROGRAM, type ScriptFile } from "../../shared/script.ts"

/**
 * What keeps a script from running, as its folder is: what `script.json` says wrong
 * (`scriptFileIssues`), a `script.json` that cannot be read, a program that is not there, a link or
 * a folder of packages in it (`foreignEntriesOf`). Pure.
 * A script with any issue neither saves from the editor nor launches.
 */

/** What the folder of a script says of it. */
export interface FolderFacts {
  /** Its program, `script.ts`, is a file of the folder. */
  readonly hasProgram: boolean
  /** Its links, by path from the folder: none when absent. */
  readonly links?: ReadonlyArray<string>
  /** Its folders of packages (`node_modules/`), by path from the folder: none when absent. */
  readonly packages?: ReadonlyArray<string>
  /** A file imports `daive:variables` other than by names (`VariableImports.otherwise`). */
  readonly variablesWhole?: boolean
}

/** What the folder keeps from running: its program missing, a link, a folder of packages. */
export const folderIssues = (facts: FolderFacts): ReadonlyArray<Issue> => [
  ...(facts.hasProgram
    ? []
    : [issueOf(ScriptMessages.text("issue.noProgram", { file: SCRIPT_PROGRAM }), "code")]),
  ...(facts.links ?? []).map((path) =>
    issueOf(ScriptMessages.text("issue.link", { path }), "code"),
  ),
  ...(facts.packages ?? []).map((path) =>
    issueOf(ScriptMessages.text("issue.packages", { path }), "code"),
  ),
  ...(facts.variablesWhole === true
    ? [issueOf(ScriptMessages.text("issue.variablesWhole"), "code")]
    : []),
]

/** The reason of a folder with no `script.json`. */
export const missingFileReason = (): Text => ScriptMessages.text("issue.fileMissing")

/** Every issue of the script `name` whose `script.json` reads as `file`, in a folder of `facts`. */
export const scriptIssues = (
  name: string,
  file: ScriptFile,
  facts: FolderFacts,
): ReadonlyArray<Issue> => [...scriptFileIssues(name, file), ...folderIssues(facts)]

/**
 * Every issue of a script whose `script.json` cannot be read, for `reason` (a nested Text, or the
 * parser's words as a literal): that one, then the folder's.
 */
export const unreadableIssues = (reason: Text, facts: FolderFacts): ReadonlyArray<Issue> => [
  issueOf(ScriptMessages.text("issue.fileUnreadable", { reason }), "file"),
  ...folderIssues(facts),
]
