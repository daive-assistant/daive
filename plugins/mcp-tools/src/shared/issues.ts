import { type InputSpec, type Issue, issueOf } from "@daive/sdk/contracts"
import { ToolsMessages } from "../messages.ts"
import { holdsFile, mustGive, parametersOf, type ToolScript } from "./modelView.ts"
import { TOOL_LIMITS, TOOL_NAME, type ToolDocument } from "./tool.ts"

const t = ToolsMessages.text

/** What is known of a tool's script to judge the tool; `null`: it is not among my scripts. */
export type JudgedScript = ToolScript & { readonly issues: ReadonlyArray<unknown> }

/** Why the script `name` cannot be a tool: its own problems, an input Claude cannot give. */
export const scriptIssues = (name: string, script: JudgedScript): ReadonlyArray<Issue> => [
  ...(script.issues.length === 0
    ? []
    : [issueOf(t("issue.scriptIssues", { script: name, count: script.issues.length }), "script")]),
  ...parametersOf(script)
    .filter((input: InputSpec) => holdsFile(input.type) && mustGive(input))
    .map((input) => issueOf(t("issue.parameterFile", { name: input.name }), "script")),
]

/**
 * What is wrong with a tool, by field (`at`): a tool with one is not given to the sessions. Pure.
 */
export const toolIssues = (
  name: string,
  document: ToolDocument,
  script: JudgedScript | null,
): ReadonlyArray<Issue> => {
  const long = (text: string, max: number, message: ReturnType<typeof t>, at: string) =>
    text.length > max ? [issueOf(message, at)] : []
  const { timeout } = document
  return [
    ...(TOOL_NAME.test(name) ? [] : [issueOf(t("issue.nameInvalid"), "name")]),
    ...(script === null
      ? [issueOf(t("issue.scriptMissing", { script: document.script }), "script")]
      : scriptIssues(document.script, script)),
    ...(document.label.trim() === "" ? [issueOf(t("issue.labelEmpty"), "label")] : []),
    ...long(
      document.label,
      TOOL_LIMITS.labelChars,
      t("issue.labelLong", { max: TOOL_LIMITS.labelChars }),
      "label",
    ),
    ...(document.description.trim() === ""
      ? [issueOf(t("issue.descriptionEmpty"), "description")]
      : []),
    ...long(
      document.description,
      TOOL_LIMITS.descriptionChars,
      t("issue.descriptionLong", { max: TOOL_LIMITS.descriptionChars }),
      "description",
    ),
    ...Object.entries(document.parameters ?? {}).flatMap(([parameter, text]) =>
      long(
        text,
        TOOL_LIMITS.parameterChars,
        t("issue.descriptionLong", { max: TOOL_LIMITS.parameterChars }),
        `parameters.${parameter}`,
      ),
    ),
    ...long(
      document.group ?? "",
      TOOL_LIMITS.groupChars,
      t("issue.groupLong", { max: TOOL_LIMITS.groupChars }),
      "group",
    ),
    ...(timeout === undefined ||
    (Number.isInteger(timeout) && timeout >= 1 && timeout <= TOOL_LIMITS.maxTimeoutSeconds)
      ? []
      : [issueOf(t("issue.timeout", { max: TOOL_LIMITS.maxTimeoutSeconds }), "timeout")]),
  ]
}
