import { type Effects, type Effort, type PlacementRule, WORKSPACE_KIND } from "@daive/sdk/contracts"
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
