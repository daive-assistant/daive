import {
  type CatalogSnapshot,
  InputName,
  type Issue,
  isLiteral,
  issueOf,
  type OperationInfo,
  type SessionToolInfo,
  type TargetKindInfo,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { AgentMessages } from "../messages.ts"
import { type AgentDocument, NAME_PATTERN, TURNS } from "./document.ts"

const PLACEHOLDER = /\{\{\s*([^{}\s]*)\s*\}\}/g

/** The names of the `{{ name }}` placeholders of `text`, in order, each once. */
export const placeholdersOf = (text: string): ReadonlyArray<string> => [
  ...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? "")),
]

/** `{{ name }}`, as the editor inserts it. */
export const placeholder = (name: string): string => `{{ ${name} }}`

const isInputName = Schema.is(InputName)

/**
 * What is wrong with an agent document by itself, each `Issue` at its field (`name`,
 * `instructions`, `inputs.2.name`, `limits.turns`). Pure: the editor shows them as the person
 * types, the server refuses a save that has any, and the catalog lists an agent file edited by
 * hand with them. What depends on the plugins of the project (a kind, an operation) is
 * `environmentIssues`; the core adds its own checks of bindings and placement.
 */
export const agentIssues = (document: AgentDocument): ReadonlyArray<Issue> => {
  const found: Array<Issue> = []
  const add = (text: Parameters<typeof issueOf>[0], at: string) => found.push(issueOf(text, at))

  if (document.name.trim() === "") add(AgentMessages.text("issue.nameEmpty"), "name")
  else if (!NAME_PATTERN.test(document.name)) add(AgentMessages.text("issue.nameInvalid"), "name")
  if (document.label.trim() === "") add(AgentMessages.text("issue.labelEmpty"), "label")
  if (document.instructions.trim() === "") {
    add(AgentMessages.text("issue.instructionsEmpty"), "instructions")
  }

  const declared = new Set<string>()
  document.inputs.forEach((input, index) => {
    const at = `inputs.${index}`
    if (!isInputName(input.name) || input.name.startsWith("daive_")) {
      add(AgentMessages.text("issue.inputNameInvalid", { name: input.name }), `${at}.name`)
    } else if (declared.has(input.name)) {
      add(AgentMessages.text("issue.inputDuplicate", { name: input.name }), `${at}.name`)
    }
    declared.add(input.name)
    if (isLiteral(input.label) && input.label.literal.trim() === "") {
      add(AgentMessages.text("issue.inputLabelEmpty"), `${at}.label`)
    }
  })

  // The fields of its output, as Claude declares them.
  const outputNames = new Set<string>()
  ;(document.outputs ?? []).forEach((output, index) => {
    const at = `outputs.${index}`
    if (!isInputName(output.name)) {
      add(AgentMessages.text("issue.outputNameInvalid", { name: output.name }), `${at}.name`)
    } else if (outputNames.has(output.name)) {
      add(AgentMessages.text("issue.outputDuplicate", { name: output.name }), `${at}.name`)
    }
    outputNames.add(output.name)
    if (isLiteral(output.label) && output.label.literal.trim() === "") {
      add(AgentMessages.text("issue.outputLabelEmpty"), `${at}.label`)
    }
    if (output.description.trim() === "") {
      add(AgentMessages.text("issue.outputDescriptionEmpty"), `${at}.description`)
    }
    if (output.type === "file") add(AgentMessages.text("issue.outputFile"), `${at}.type`)
  })

  document.bindings.forEach((binding, index) => {
    for (const name of Object.keys(binding.inputs ?? {})) {
      if (!declared.has(name)) {
        add(AgentMessages.text("issue.bindingStray", { name }), `bindings.${index}.inputs.${name}`)
      }
    }
  })

  const placement = document.placement
  if (placement?._tag === "Isolated") {
    for (const name of [placement.name, placement.base, placement.when]) {
      if (name !== undefined && !declared.has(name)) {
        add(AgentMessages.text("issue.placementInput", { name }), "placement")
      }
    }
  }

  for (const used of placeholdersOf(document.instructions)) {
    if (!declared.has(used)) {
      add(AgentMessages.text("issue.unknownInput", { name: used }), "instructions")
    }
  }

  // "Other" chosen and no id typed: it would run on nothing the person picked.
  if (document.model !== undefined && document.model.trim() === "") {
    add(AgentMessages.text("issue.modelEmpty"), "model")
  }

  const turns = document.limits?.turns
  if (turns !== undefined && (!Number.isInteger(turns) || turns < TURNS.min || turns > TURNS.max)) {
    add(
      AgentMessages.text("issue.turnsInvalid", { min: TURNS.min, max: TURNS.max }),
      "limits.turns",
    )
  }
  return found
}

/** What `environmentIssues` checks an agent against: the catalog of the project's plugins. */
export interface AgentEnvironment {
  readonly targetKinds: ReadonlyArray<TargetKindInfo>
  readonly operations: ReadonlyArray<OperationInfo>
  /** The session tools plugins offer to actions: an agent names them like operations. */
  readonly tools?: ReadonlyArray<SessionToolInfo> | undefined
}

/**
 * What depends on the plugins of the project: a kind of target or an operation no plugin brings
 * ("No enabled plugin brings gitlab.merge_request targets"), a field or a stage its kind does not
 * have. An agent is still saved with them: they go away once the plugin is listed again.
 */
export const environmentIssues = (
  document: AgentDocument,
  catalog: AgentEnvironment,
): ReadonlyArray<Issue> => {
  const kinds = new Set(catalog.targetKinds.map((one) => one.kind))
  const operations = new Set([
    ...catalog.operations.map((one) => one.id),
    ...(catalog.tools ?? []).filter((one) => one.offered).map((one) => one.id),
  ])
  const found: Array<Issue> = []
  const add = (text: Parameters<typeof issueOf>[0], at: string) => found.push(issueOf(text, at))
  document.bindings.forEach((binding, index) => {
    const at = `bindings.${index}`
    if (binding.kind !== "*" && !kinds.has(binding.kind)) {
      add(AgentMessages.text("issue.kindMissing", { kind: binding.kind }), `${at}.kind`)
      return
    }
    const info = catalog.targetKinds.find((one) => one.kind === binding.kind)
    if (info === undefined) return
    for (const [name, source] of Object.entries(binding.inputs ?? {})) {
      if (
        source.from === "target" &&
        source.field !== undefined &&
        !info.fields.some((field) => field.name === source.field)
      ) {
        add(
          AgentMessages.text("issue.fieldUnknown", { field: source.field }),
          `${at}.inputs.${name}`,
        )
      }
    }
    for (const stage of binding.recommendAt ?? []) {
      if (!info.stages.some((one) => one.id === stage)) {
        add(AgentMessages.text("issue.stageUnknown", { stage }), `${at}.recommendAt`)
      }
    }
  })
  document.tools?.forEach((tool, index) => {
    if (!operations.has(tool)) {
      add(AgentMessages.text("issue.operationMissing", { operation: tool }), `tools.${index}`)
    }
  })
  return found
}

const ENVIRONMENT_CODES = ["kindMissing", "operationMissing", "fieldUnknown", "stageUnknown"].map(
  (code) => `${AgentMessages.namespace}.issue.${code}`,
)

/** Whether `issue` is one of `environmentIssues`: shown, but never in the way of a save. */
export const isEnvironmentIssue = (issue: Issue): boolean => ENVIRONMENT_CODES.includes(issue.code)

/** The catalog an editor checks a document against, while the core has not answered yet. */
export const NO_CATALOG: Pick<CatalogSnapshot, "targetKinds" | "operations" | "tools"> = {
  targetKinds: [],
  operations: [],
  tools: [],
}
