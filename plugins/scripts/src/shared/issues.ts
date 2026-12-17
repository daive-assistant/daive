import { type Issue, isListType, issueOf, type OutputSpec } from "@daive/sdk/contracts"
import { ScriptMessages } from "../messages.ts"
import { isScriptName, type ScriptFile } from "./script.ts"

const isFileOutput = (spec: OutputSpec): boolean =>
  spec.type === "file" || (isListType(spec.type) && spec.type.list === "file")

/**
 * What is wrong with a script as written, whatever the machine: its name, its description, an
 * output of type `file`. Each issue says where with `at` (`name`, `description`,
 * `outputs.<i>.type`). Pure, shared by the editor (issues by field as the person types) and the
 * server (a save with any is refused, a launch fails).
 *
 * What the core checks of every action (input and output names, duplicates, defaults, bindings,
 * placement) is `launchableIssues`, not repeated here. What depends on the folder (the program
 * file, an unreadable `script.json`) is the server's.
 */
export const scriptFileIssues = (name: string, file: ScriptFile): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  if (!isScriptName(name)) issues.push(issueOf(ScriptMessages.text("issue.nameInvalid"), "name"))
  if (file.description.trim() === "") {
    issues.push(issueOf(ScriptMessages.text("issue.descriptionEmpty"), "description"))
  }
  file.outputs.forEach((output, index) => {
    if (isFileOutput(output)) {
      issues.push(issueOf(ScriptMessages.text("issue.outputFile"), `outputs.${index}.type`))
    }
  })
  return issues
}
