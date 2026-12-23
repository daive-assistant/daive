import {
  type Issue,
  isFileType,
  issueOf,
  looksLikeSecretWrite,
  MY_SECRET_NAME_PATTERN,
  type OperationInfo,
  type OutputSpec,
  secretWriteOf,
  someType,
} from "@daive/sdk/contracts"
import { ScriptMessages } from "../messages.ts"
import { isScriptName, type ScriptFile } from "./script.ts"

const isFileOutput = (spec: OutputSpec): boolean => someType(spec.type, isFileType)

/**
 * What is wrong with a script as written, whatever the machine: its name, its description, an
 * output of type `file`. Each issue says where with `at` (`name`, `description`,
 * `outputs.<i>.type`). Pure, shared by the editor (issues by field as the person types) and the
 * server (a save with any is refused, a launch fails).
 *
 * What the core checks of every action (input and output names, duplicates, defaults, bindings,
 * placement) is `launchableIssues`, not repeated here. What depends on the folder (the program
 * file, an unreadable `script.json`) is the server's; what depends on the plugins of the project
 * is `writesIssues`.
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
  file.secrets?.forEach((name, index) => {
    if (!MY_SECRET_NAME_PATTERN.test(name)) {
      issues.push(issueOf(ScriptMessages.text("issue.secretName", { name }), `secrets.${index}`))
    }
  })
  file.writes?.forEach((write, index) => {
    if (!looksLikeSecretWrite(write)) return
    const key =
      secretWriteOf(write) === null
        ? "issue.writeCall"
        : (file.secrets ?? []).length === 0
          ? "issue.writeNoSecret"
          : null
    if (key !== null) {
      issues.push(issueOf(ScriptMessages.text(key, { write }), `writes.${index}`))
    }
  })
  return issues
}

/**
 * What is wrong with the writes `file` declares (`writes.<i>`), against the `functions` the
 * plugins offer now: a name that is none of them, or one that only reads. Like a binding on a kind
 * nobody brings, it keeps the script from launching, not from being saved: the plugin may be one
 * this project does not list yet. Pure.
 */
export const writesIssues = (
  file: Pick<ScriptFile, "writes">,
  functions: ReadonlyArray<Pick<OperationInfo, "id" | "effect">>,
): ReadonlyArray<Issue> =>
  (file.writes ?? []).flatMap((id, index) => {
    // A request with a secret: no plugin offers it (`scriptFileIssues`).
    if (looksLikeSecretWrite(id)) return []
    const found = functions.find((one) => one.id === id)
    if (found?.effect === "write") return []
    const key = found === undefined ? "issue.writeUnknown" : "issue.writeReads"
    return [issueOf(ScriptMessages.text(key, { id }), `writes.${index}`)]
  })
