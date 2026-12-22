import {
  type Effects,
  type Effort,
  type InputSpec,
  type PlacementRule,
  type PlannedInput,
  type ProjectVariable,
  type Trust,
  textOf,
  variableRef,
  variableTrust,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import {
  type AgentDocument,
  type Autonomy,
  DEFAULT_AUTONOMY,
  DEFAULT_EFFECTS,
} from "../../shared/document.ts"

/**
 * "At launch": what a launch of the agent does, in four steps (its inputs, where, the session,
 * its result). The same in the editor's column and, as taglines, in a proposal of the author.
 */
export interface LaunchSummary {
  /** The kinds whose targets fill at least one input. */
  readonly from: ReadonlyArray<string>
  /** The inputs no binding fills: typed at launch. */
  readonly typed: ReadonlyArray<string>
  readonly inputs: number
  readonly placement: PlacementRule
  /** It plugs onto a target: the workspace is the target's; otherwise picked at launch. */
  readonly onTarget: boolean
  readonly autonomy: Autonomy
  /** `null`: Claude Code's default model. */
  readonly model: string | null
  readonly effort: Effort | null
  /** `null`: no limit. */
  readonly turns: number | null
  readonly tools: ReadonlyArray<string>
  readonly effects: Effects
  /** Fields of the output, beyond the verdict. */
  readonly outputs: number
  /** Nothing to launch while the instructions are empty: the session's step is muted. */
  readonly ready: boolean
}

export const launchSummaryOf = (document: AgentDocument): LaunchSummary => {
  const filled = (name: string) =>
    document.bindings.some((binding) => binding.inputs?.[name] !== undefined)
  return {
    from: document.bindings
      .filter((binding) => Object.keys(binding.inputs ?? {}).length > 0)
      .map((binding) => binding.kind),
    typed: document.inputs.filter((input) => !filled(input.name)).map((input) => input.name),
    inputs: document.inputs.length,
    placement: document.placement ?? { _tag: "Here" },
    onTarget: document.bindings.some((binding) => binding.kind !== WORKSPACE_KIND),
    autonomy: document.autonomy ?? DEFAULT_AUTONOMY,
    model: document.model === undefined || document.model === "" ? null : document.model,
    effort: document.effort ?? null,
    turns: document.limits?.turns ?? null,
    tools: document.tools ?? [],
    effects: document.effects ?? DEFAULT_EFFECTS,
    outputs: document.outputs?.length ?? 0,
    ready: document.instructions.trim() !== "",
  }
}

/** A piece of the instructions: text, or the name of the input a placeholder puts there. */
export type Segment = { readonly text: string } | { readonly input: string }

/** The instructions cut at their placeholders (`{{ name }}`): text and input names alternate. */
export const segmentsOf = (instructions: string): ReadonlyArray<Segment> => {
  const parts: Array<Segment> = []
  let at = 0
  for (const match of instructions.matchAll(/\{\{\s*([^{}\s]*)\s*\}\}/g)) {
    const start = match.index
    if (start > at) parts.push({ text: instructions.slice(at, start) })
    parts.push({ input: match[1] ?? "" })
    at = start + match[0].length
  }
  if (at < instructions.length) parts.push({ text: instructions.slice(at) })
  return parts
}

/** A piece of "What Claude will read": text, a value with who wrote it, or a value still missing. */
export type ReadPart =
  | { readonly text: string }
  | { readonly name: string; readonly value: string; readonly trust: Trust }
  | { readonly missing: string }

/**
 * The instructions as Claude will read them with the launch dialog's values: a value given is put
 * in, apart, with its trust (written by others, it is quoted as untrusted); a value not ready (not
 * given yet, still read from its target, left empty, or not of its type) stays its placeholder.
 */
export const readPartsOf = (
  instructions: string,
  inputs: ReadonlyArray<Pick<PlannedInput, "name" | "value" | "trust" | "state">>,
  specs: ReadonlyArray<Pick<InputSpec, "name" | "type">> = [],
  variables: ReadonlyArray<ProjectVariable> = [],
): ReadonlyArray<ReadPart> =>
  segmentsOf(instructions).map((part): ReadPart => {
    if ("text" in part) return part
    const variable = variables.find((one) => variableRef(one.name) === part.input)
    if (variable !== undefined) {
      const value = textOf(variable.value, variable.type)
      return { name: part.input, value, trust: variableTrust(variable) }
    }
    const input = inputs.find((one) => one.name === part.input)
    if (input === undefined || input.state !== "ready") return { missing: part.input }
    const type = specs.find((one) => one.name === part.input)?.type
    return { name: part.input, value: textOf(input.value, type), trust: input.trust }
  })
