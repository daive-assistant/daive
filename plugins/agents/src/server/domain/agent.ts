import {
  type ActionDef,
  buttonLookOf,
  type EventKind,
  isRequired,
  issuePlace,
  issueWords,
  literal,
  OUTPUT_LIMITS,
  type OutputSpec,
  operationToolName,
  outputsSize,
  type Run,
  type SessionListen,
  type SessionResultSpec,
  type Value,
  valueIssues,
  withNamedTargets,
} from "@daive/sdk/contracts"
import type { RunSessionSpec } from "@daive/sdk/server"
import {
  type AgentDocument,
  DEFAULT_AUTONOMY,
  DEFAULT_EFFECTS,
  modeOf,
  NAME_PATTERN,
  outputsOf,
} from "../../shared/document.ts"
import {
  listenOf,
  type OfferableAgent,
  usableSubscriptions,
  variablesOf,
} from "../../shared/issues.ts"
import type { AgentEntry } from "../../shared/rpcs.ts"
/** The plugin's id: its tools are `agents_<name>`, its pages under `/p/agents`. */
export const PLUGIN_ID = "agents"

/** The kind of action this plugin brings, global and singular: a run's subject is `agent:<name>`. */
export const AGENT_KIND = "agent"

/** What the model reads when the person resumes a run that stopped (English, model-facing). */
export const CONTINUE = "Continue where you stopped."

/** The editor of the draft `id`, and of the agent `name`: where an author's label leads. */
export const draftRoute = (id: string) => `/p/${PLUGIN_ID}/d/${id}`
export const agentRoute = (name: string) => `/p/${PLUGIN_ID}/a/${name}`

/**
 * The definition the catalog lists for an agent: its words as the person wrote them (`literal`),
 * its next-step button, its inputs, outputs, bindings, placement and effects, the tools its
 * sessions get, and its own problems. A file that did not decode is still listed, empty and with
 * its problem, so that menus say why it cannot run. `null` for a file whose name cannot be a
 * definition's.
 */
export const actionDefOf = (entry: AgentEntry): ActionDef | null => {
  if (!NAME_PATTERN.test(entry.name)) return null
  const document = entry.document
  if (document === null) {
    return {
      name: entry.name,
      label: literal(entry.name),
      description: literal(""),
      inputs: [],
      outputs: [],
      bindings: [],
      effects: DEFAULT_EFFECTS,
      issues: entry.issues,
      digest: entry.digest,
    }
  }
  const button = buttonLookOf(document.button)
  const variables = variablesOf(document)
  return {
    name: entry.name,
    label: literal(document.label.trim() === "" ? entry.name : document.label),
    description: literal(document.description),
    ...(button === undefined ? {} : { button }),
    inputs: document.inputs,
    outputs: outputsOf(document),
    ...(document.output === undefined ? {} : { output: document.output }),
    bindings: document.bindings,
    ...(document.placement === undefined ? {} : { placement: document.placement }),
    ...(document.workspaces === undefined ? {} : { workspaces: document.workspaces }),
    ...(document.inMenus === undefined ? {} : { inMenus: document.inMenus }),
    effects: document.effects ?? DEFAULT_EFFECTS,
    issues: entry.issues,
    digest: entry.digest,
    ...(variables.length === 0 ? {} : { variables }),
    ...((document.tools ?? []).length === 0 ? {} : { tools: document.tools }),
    ...(document.checks === undefined ? {} : { checks: document.checks }),
  }
}

/** What a run of `document` asks of its session's answers: the default verdict, its outputs, and how they show. */
export const resultSpecOf = (document: AgentDocument): SessionResultSpec => ({
  verdict: true,
  outputs: outputsOf(document),
  ...(document.output === undefined ? {} : { form: document.output }),
})

/** How many times a run asks its session to declare its result again. */
export const MAX_CORRECTIONS = 2

/** At most this many problems of one output are told at once: the others come at the next try. */
const MAX_PROBLEMS = 10

/**
 * What is wrong with `data`, declared with the verdict `ok` against `outputs`, in English for the
 * model: a required field missing, a value of another type, the whole over its limit. A target
 * written as text passes here: the kind looks it up after.
 */
export const outputProblemsOf = (
  outputs: ReadonlyArray<OutputSpec>,
  data: Readonly<Record<string, unknown>>,
): ReadonlyArray<string> => {
  const problems: Array<string> = []
  const kept: Record<string, Value> = {}
  for (const spec of outputs) {
    const value = data[spec.name] as Value | undefined
    if (value === undefined || value === null) {
      if (isRequired(spec)) problems.push(`\`${spec.name}\` is missing`)
      continue
    }
    kept[spec.name] = value
    const named = withNamedTargets(spec.type, value, ({ kind, text }) => ({
      kind,
      id: text,
      label: text,
    }))
    for (const issue of valueIssues(spec.type, named).slice(0, MAX_PROBLEMS)) {
      problems.push(
        `\`${issuePlace(spec.name, issue)}\` does not fit its type (${issueWords(issue)})`,
      )
    }
  }
  if (outputsSize(kept) > OUTPUT_LIMITS.json) {
    problems.push(`the fields are over ${OUTPUT_LIMITS.json / 1024} KiB together`)
  }
  return problems
}

/** What the session is told when its declared result is missing or does not fit. */
export const correctionOf = (problems: ReadonlyArray<string>): string =>
  `Your declared result is missing or does not fit: ${problems.join("; ")}. Declare it again, with every required field of \`data\`.`

/** The first target a run was launched on, by its label: what its session is named after. */
const targetLabelOf = (run: Run): string | null => {
  for (const refs of Object.values(run.targets)) {
    const first = refs[0]
    if (first !== undefined) return first.label
  }
  return null
}

/** The session of a run: named by keys (`fix-ci · team/api!42`), never by a title. */
export const titleOf = (document: AgentDocument, run: Run): string =>
  `${document.name} · ${targetLabelOf(run) ?? run.placement.workspace}`

/**
 * What a session of `document` listens to, copied when it opens: its subscriptions that have no
 * problem among my agents (`agents`) and the kinds of event declared now (`kinds`), each offering
 * the agent it names. One with a problem is left out alone: the agent still runs, without it.
 */
export const listensOf = (
  document: AgentDocument,
  agents: ReadonlyArray<OfferableAgent>,
  kinds: ReadonlyArray<EventKind>,
): ReadonlyArray<SessionListen> => usableSubscriptions(document, agents, kinds).map(listenOf)

/**
 * The session a run of `document` opens: its model, effort, autonomy as a permission mode, turn
 * limit, declared result, the session tools it names, my other agents as subagents, and what it
 * listens to (`listensOf`). The core sets the rest (folder, run,
 * origin, workspace, worktree), and caps the mode of a run an automation launched alone.
 */
export const sessionSpecOf = (
  document: AgentDocument,
  run: Run,
  listens: ReadonlyArray<SessionListen> = [],
): RunSessionSpec => {
  const tools = (document.tools ?? []).map(operationToolName)
  const turns = document.limits?.turns
  return {
    title: titleOf(document, run),
    permissionMode: modeOf(document.autonomy ?? DEFAULT_AUTONOMY),
    result: resultSpecOf(document),
    // An agent may wait for what it needs (`sleep_until`) instead of polling: its run waits too.
    canSleep: true,
    // Its session is offered my other agents as subagents, those bound to what it works on.
    subagents: true,
    ...(document.model === undefined || document.model === "" ? {} : { model: document.model }),
    ...(document.effort === undefined ? {} : { effort: document.effort }),
    ...(turns === undefined ? {} : { maxTurns: turns }),
    ...(tools.length === 0 ? {} : { tools }),
    // While it is active, it hears what happens to its targets, as its subscriptions say.
    ...(listens.length === 0 ? {} : { listens }),
  }
}

export { outputsOf }
