import type { MyScript } from "@daive/plugin-scripts/shared"
import {
  checkValue,
  followSpecs,
  type InputSpec,
  type Issue,
  isRequired,
  issueOf,
  type NamedSchema,
  type OutputSpec,
  type Value,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { TemplatesMessages } from "../messages.ts"
import { markdownIssues } from "./markdown.ts"
import { isMarkdown, isTemplateInput, TemplateFile, type Values } from "./template.ts"

const decodeFile = Schema.decodeUnknownResult(Schema.fromJsonString(TemplateFile))

/**
 * `template.json` read from its text, each schema it refers to as it is in `schemas`; `null` with
 * why when it does not read.
 */
export const readTemplateFile = (
  text: string | null,
  schemas: ReadonlyArray<NamedSchema>,
): { readonly file: TemplateFile | null; readonly issues: ReadonlyArray<Issue> } => {
  if (text === null) {
    return { file: null, issues: [issueOf(TemplatesMessages.text("issue.noFile"))] }
  }
  const read = decodeFile(text)
  if (read._tag === "Failure") {
    const reason = read.failure.message.split("\n").slice(0, 3).join(" ").slice(0, 300)
    return { file: null, issues: [issueOf(TemplatesMessages.text("issue.unreadable", { reason }))] }
  }
  const { inputs, outputs, ...rest } = read.success
  const file: TemplateFile = {
    ...rest,
    inputs: followSpecs(inputs, schemas),
    ...(outputs === undefined ? {} : { outputs: followSpecs(outputs, schemas) }),
  }
  return { file, issues: templateIssues(file) }
}

/** What is wrong with a template as written, whatever the machine. */
export const templateIssues = (file: TemplateFile): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  if (file.label.trim() === "") {
    issues.push(issueOf(TemplatesMessages.text("issue.labelEmpty"), "label"))
  }
  if (isMarkdown(file) && file.outputs !== undefined) {
    issues.push(issueOf(TemplatesMessages.text("issue.markdownOutputs"), "outputs"))
  }
  const seen = new Set<string>()
  file.inputs.forEach((input, index) => {
    const at = `inputs.${index}`
    if (seen.has(input.name)) {
      issues.push(
        issueOf(TemplatesMessages.text("issue.inputTwice", { name: input.name }), `${at}.name`),
      )
    }
    seen.add(input.name)
    if (!isTemplateInput(input.type)) {
      issues.push(
        issueOf(TemplatesMessages.text("issue.inputType", { name: input.name }), `${at}.type`),
      )
    } else if (input.default !== undefined) {
      const found = checkValue(input.type, input.default)
      if (found !== null) issues.push({ ...found, at: `${at}.default` })
    }
  })
  const given = new Set<string>()
  file.outputs?.forEach((output, index) => {
    const at = `outputs.${index}`
    if (given.has(output.name)) {
      issues.push(
        issueOf(TemplatesMessages.text("issue.outputTwice", { name: output.name }), `${at}.name`),
      )
    }
    given.add(output.name)
    if (!isTemplateInput(output.type)) {
      issues.push(
        issueOf(TemplatesMessages.text("issue.outputType", { name: output.name }), `${at}.type`),
      )
    }
  })
  for (const [name, from] of Object.entries(file.data?.inputs ?? {})) {
    if (!seen.has(from)) {
      issues.push(
        issueOf(TemplatesMessages.text("issue.mappingUnknown", { from }), `data.inputs.${name}`),
      )
    }
  }
  return issues
}

/** What the script `script` is given of a template's inputs: its input, by the template's. */
export const mappingOf = (
  file: Pick<TemplateFile, "inputs" | "data">,
  script: Pick<MyScript, "inputs">,
): Readonly<Record<string, string>> =>
  file.data?.inputs ??
  Object.fromEntries(
    script.inputs
      .filter((one) => file.inputs.some((input) => input.name === one.name))
      .map((one) => [one.name, one.name]),
  )

/** What the script is launched with, from the template's inputs. */
export const scriptInputs = (
  file: TemplateFile,
  script: Pick<MyScript, "inputs">,
  inputs: Values,
): Readonly<Record<string, Value>> =>
  Object.fromEntries(
    Object.entries(mappingOf(file, script)).flatMap(([to, from]) => {
      const value = inputs[from]
      return value === undefined ? [] : [[to, value]]
    }),
  )

/**
 * What is wrong with a template's data given my scripts of now; none without a script. `text`: that
 * of a Markdown template (`null` for a view), which may read only what its script gives.
 */
export const dataIssues = (
  file: TemplateFile,
  scripts: ReadonlyArray<Pick<MyScript, "name" | "inputs" | "outputs" | "issues" | "writes">>,
  text: string | null,
): ReadonlyArray<Issue> => {
  if (file.data === undefined) return []
  const { script: name } = file.data
  const script = scripts.find((one) => one.name === name)
  if (script === undefined) {
    return [issueOf(TemplatesMessages.text("issue.scriptUnknown", { name }), "data.script")]
  }
  const issues: Array<Issue> = []
  if (script.issues.length > 0) {
    issues.push(issueOf(TemplatesMessages.text("issue.scriptIssues", { name }), "data.script"))
  }
  // A view only shows: Claude opens one without a card, so its script may write nothing unasked.
  if (script.writes.length > 0) {
    issues.push(issueOf(TemplatesMessages.text("issue.scriptWrites", { name }), "data.script"))
  }
  const mapping = mappingOf(file, script)
  for (const input of Object.keys(mapping)) {
    if (!script.inputs.some((one) => one.name === input)) {
      issues.push(
        issueOf(
          TemplatesMessages.text("issue.scriptInputUnknown", { name, input }),
          `data.inputs.${input}`,
        ),
      )
    }
  }
  for (const input of script.inputs) {
    if (isRequired(input) && input.default === undefined && mapping[input.name] === undefined) {
      issues.push(
        issueOf(
          TemplatesMessages.text("issue.scriptInputMissing", { name, input: input.name }),
          "data.inputs",
        ),
      )
    }
  }
  if (text !== null) {
    // Its folder tells the others, which its script changes nothing to.
    const told = new Set(markdownIssues(text, file, null).map((one) => JSON.stringify(one)))
    issues.push(
      ...markdownIssues(text, file, script).filter((one) => !told.has(JSON.stringify(one))),
    )
  }
  return issues
}

/** `given` as the inputs `specs`: the defaults filled in, each checked, the others left out. */
export const inputsOf = (
  specs: ReadonlyArray<Pick<InputSpec, "name" | "type" | "required" | "default">>,
  given: Values,
): { readonly inputs: Values; readonly issues: ReadonlyArray<Issue> } => {
  const issues: Array<Issue> = []
  const inputs: Record<string, Values[string]> = {}
  for (const spec of specs) {
    const held = given[spec.name] ?? null
    const value = held === null || held === "" ? (spec.default ?? null) : held
    if (value === null) {
      if (isRequired(spec)) {
        issues.push(
          issueOf(TemplatesMessages.text("issue.inputMissing", { name: spec.name }), spec.name),
        )
      }
      continue
    }
    const found = checkValue(spec.type, value)
    if (found === null) inputs[spec.name] = value
    else {
      issues.push({
        ...found,
        at: found.at === undefined ? spec.name : `${spec.name}.${found.at}`,
      })
    }
  }
  return { inputs, issues }
}

/** What a form gives, `given`, as the outputs `specs`: each checked, one it does not declare refused. */
export const outputsOf = (
  specs: ReadonlyArray<OutputSpec>,
  given: Values,
): { readonly outputs: Values; readonly issues: ReadonlyArray<Issue> } => {
  const { inputs: outputs, issues } = inputsOf(specs, given)
  const unknown = Object.keys(given).filter((name) => !specs.some((one) => one.name === name))
  return {
    outputs,
    issues: [
      ...issues,
      ...unknown.map((name) =>
        issueOf(TemplatesMessages.text("issue.outputUnknown", { name }), name),
      ),
    ],
  }
}
