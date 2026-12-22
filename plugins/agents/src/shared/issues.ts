import {
  type CatalogSnapshot,
  checksIssues,
  type EventKind,
  eventGrammar,
  InputName,
  type Issue,
  isFileType,
  isLiteral,
  issueOf,
  listenIdOf,
  type OperationInfo,
  type ProjectVariable,
  parseFilter,
  type SessionListen,
  type SessionToolInfo,
  someType,
  type TargetKindInfo,
  VariablesMessages,
  variableOfRef,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { AgentMessages } from "../messages.ts"
import {
  type AgentDocument,
  NAME_PATTERN,
  SUBSCRIPTION_LIMITS,
  type Subscription,
  TURNS,
} from "./document.ts"

const PLACEHOLDER = /\{\{\s*([^{}\s]*)\s*\}\}/g

/** The names of the `{{ name }}` placeholders of `text`, in order, each once. */
export const placeholdersOf = (text: string): ReadonlyArray<string> => [
  ...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? "")),
]

/** The variables of the project the instructions of `document` read (`{{ vars.name }}`). */
export const variablesOf = (document: Pick<AgentDocument, "instructions">): ReadonlyArray<string> =>
  placeholdersOf(document.instructions).flatMap((one) => variableOfRef(one) ?? [])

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
    if (someType(output.type, isFileType)) add(AgentMessages.text("issue.outputFile"), `${at}.type`)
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
    // A variable of the project is checked against the project (`environmentIssues`).
    if (!declared.has(used) && variableOfRef(used) === null) {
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

  // Its subscriptions, by their shape alone: what they name is `subscriptionProblems`.
  const subscriptions = document.subscriptions ?? []
  if (subscriptions.length > SUBSCRIPTION_LIMITS.perAgent) {
    add(
      AgentMessages.text("issue.subscriptionsTooMany", { max: SUBSCRIPTION_LIMITS.perAgent }),
      "subscriptions",
    )
  }
  const pairs = new Set<string>()
  subscriptions.forEach((subscription, index) => {
    const at = `subscriptions.${index}`
    if (subscription.say.trim() === "") {
      add(AgentMessages.text("issue.subscriptionSayEmpty"), `${at}.say`)
    } else if (subscription.say.length > SUBSCRIPTION_LIMITS.say) {
      add(
        AgentMessages.text("issue.subscriptionSayTooLong", { max: SUBSCRIPTION_LIMITS.say }),
        `${at}.say`,
      )
    }
    const pair = `${subscription.on}>${subscription.offer ?? ""}`
    if (pairs.has(pair)) {
      add(AgentMessages.text("issue.subscriptionDuplicate", { on: subscription.on }), `${at}.on`)
    }
    pairs.add(pair)
  })
  if (document.checks !== undefined) found.push(...checksIssues(document.checks))
  return found
}

/** What `subscriptionProblems` reads of another agent: its name and the kinds it is bound to. */
export type OfferableAgent = Pick<AgentDocument, "name" | "bindings">

/** The placeholders every `say` may use, whatever the event: its target and its time. */
const EVENT_PLACEHOLDERS = ["target", "at"] as const

/** Whether an agent bound by `bindings` takes a target of the kind `entity`. */
const boundTo = (bindings: AgentDocument["bindings"], entity: string): boolean =>
  bindings.some((binding) => binding.kind === "*" || binding.kind === entity)

/**
 * What is wrong with one subscription in the project as it is: an event no plugin declares, or one
 * that is not about a kind the agent is bound to; a placeholder the event does not have; a filter
 * that does not read; an offered agent that does not exist, is the agent itself, or is not bound
 * to the event's kind. Each `Issue` at `subscriptions.<index>.<field>`.
 */
const problemsOf = (
  document: AgentDocument,
  subscription: Subscription,
  index: number,
  agents: ReadonlyArray<OfferableAgent>,
  kinds: ReadonlyArray<EventKind>,
): ReadonlyArray<Issue> => {
  const at = `subscriptions.${index}`
  const found: Array<Issue> = []
  const add = (text: Parameters<typeof issueOf>[0], field: string) =>
    found.push(issueOf(text, `${at}.${field}`))
  const kind = kinds.find((one) => one.name === subscription.on)
  if (kind === undefined) {
    add(AgentMessages.text("issue.subscriptionEventUnknown", { on: subscription.on }), "on")
  } else {
    const entity = kind.entity
    if (entity === undefined || !boundTo(document.bindings, entity)) {
      add(AgentMessages.text("issue.subscriptionEventUnbound", { on: subscription.on }), "on")
    }
    const known = new Set<string>([...EVENT_PLACEHOLDERS, ...Object.keys(kind.data.record)])
    for (const name of placeholdersOf(subscription.say)) {
      if (!known.has(name)) {
        add(AgentMessages.text("issue.subscriptionPlaceholder", { name }), "say")
      }
    }
    if (parseFilter(eventGrammar(kind), subscription.where ?? "")._tag === "Error") {
      add(AgentMessages.text("issue.subscriptionFilter"), "where")
    }
  }
  const offer = subscription.offer
  if (offer !== undefined) {
    const offered = agents.find((one) => one.name === offer)
    if (offer === document.name) {
      add(AgentMessages.text("issue.subscriptionOfferSelf"), "offer")
    } else if (offered === undefined) {
      add(AgentMessages.text("issue.subscriptionOfferUnknown", { name: offer }), "offer")
    } else if (kind?.entity !== undefined && !boundTo(offered.bindings, kind.entity)) {
      add(AgentMessages.text("issue.subscriptionOfferUnbound", { name: offer }), "offer")
    }
  }
  return found
}

/**
 * What is wrong with the subscriptions of `document` among the project's `agents` and the event
 * kinds its plugins declare (`kinds`). Such a problem cuts its subscription alone: the agent still
 * saves and launches, without it (`usableSubscriptions`).
 */
export const subscriptionProblems = (
  document: AgentDocument,
  agents: ReadonlyArray<OfferableAgent>,
  kinds: ReadonlyArray<EventKind>,
): ReadonlyArray<Issue> =>
  (document.subscriptions ?? []).flatMap((subscription, index) =>
    problemsOf(document, subscription, index, agents, kinds),
  )

/**
 * The subscriptions of `document` a session may listen with: the first `SUBSCRIPTION_LIMITS.perAgent`
 * that have neither a problem of shape nor one of `subscriptionProblems`, each once.
 */
export const usableSubscriptions = (
  document: AgentDocument,
  agents: ReadonlyArray<OfferableAgent>,
  kinds: ReadonlyArray<EventKind>,
): ReadonlyArray<Subscription> => {
  const seen = new Set<string>()
  return (document.subscriptions ?? [])
    .slice(0, SUBSCRIPTION_LIMITS.perAgent)
    .filter((subscription, index) => {
      const pair = `${subscription.on}>${subscription.offer ?? ""}`
      const fine =
        !seen.has(pair) &&
        subscription.say.trim() !== "" &&
        subscription.say.length <= SUBSCRIPTION_LIMITS.say &&
        problemsOf(document, subscription, index, agents, kinds).length === 0
      seen.add(pair)
      return fine
    })
}

/** The kind of action of an agent, as the catalog names it. */
const AGENT_KIND = "agent"

/**
 * What the sessions of an agent listen to for `subscription`, as they copy it when they open: the
 * same on the server (`listensOf`) and in the editor, whose « Claude runs it alone » is my yes to
 * exactly this.
 */
export const listenOf = (subscription: Subscription): SessionListen => ({
  id: listenIdOf(subscription.on, subscription.offer ?? null),
  on: subscription.on,
  where: subscription.where ?? "",
  say: subscription.say,
  offer: subscription.offer === undefined ? null : { kind: AGENT_KIND, name: subscription.offer },
})

/** What `environmentIssues` checks an agent against: the catalog of the project's plugins. */
export interface AgentEnvironment {
  readonly targetKinds: ReadonlyArray<TargetKindInfo>
  readonly operations: ReadonlyArray<OperationInfo>
  /** The session tools plugins offer to actions: an agent names them like operations. */
  readonly tools?: ReadonlyArray<SessionToolInfo> | undefined
  /** The variables of the project; absent: those its instructions read are not checked. */
  readonly variables?: ReadonlyArray<Pick<ProjectVariable, "name">> | undefined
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
  const { variables } = catalog
  if (variables !== undefined) {
    for (const name of variablesOf(document)) {
      if (!variables.some((one) => one.name === name)) {
        add(VariablesMessages.text("issue.unknown", { name }), "instructions")
      }
    }
  }
  document.tools?.forEach((tool, index) => {
    if (!operations.has(tool)) {
      add(AgentMessages.text("issue.operationMissing", { operation: tool }), `tools.${index}`)
    }
  })
  return found
}

const ENVIRONMENT_CODES = [
  `${VariablesMessages.namespace}.issue.unknown`,
  ...[
    "kindMissing",
    "operationMissing",
    "fieldUnknown",
    "stageUnknown",
    "subscriptionEventUnknown",
    "subscriptionEventUnbound",
    "subscriptionPlaceholder",
    "subscriptionFilter",
    "subscriptionOfferUnknown",
    "subscriptionOfferSelf",
    "subscriptionOfferUnbound",
  ].map((code) => `${AgentMessages.namespace}.issue.${code}`),
]

/**
 * Whether `issue` is one of `environmentIssues` or `subscriptionProblems`: shown, but never in the
 * way of a save.
 */
export const isEnvironmentIssue = (issue: Issue): boolean => ENVIRONMENT_CODES.includes(issue.code)

/** The catalog an editor checks a document against, while the core has not answered yet. */
export const NO_CATALOG: Pick<CatalogSnapshot, "targetKinds" | "operations" | "tools"> = {
  targetKinds: [],
  operations: [],
  tools: [],
}
