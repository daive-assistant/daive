import { effectiveBindings, isRequired } from "@daive/sdk/contracts"
import type { AgentDocument } from "./document.ts"

/**
 * Whether an agent is offered as a subagent of the sessions that work on what it is bound to:
 * `Offered` on the kinds of its bindings; `Unsourced` when a required input has no default and no
 * binding gives it a source (nothing would fill it there, and nobody types it). Pure: the server
 * and the editor say the same.
 */
export type SubagentStanding =
  | { readonly _tag: "Offered"; readonly kinds: ReadonlyArray<string> }
  | { readonly _tag: "Unsourced"; readonly input: string }

export const subagentStandingOf = (document: AgentDocument): SubagentStanding => {
  const bindings = effectiveBindings(document.bindings)
  for (const input of document.inputs) {
    if (!isRequired(input) || input.default !== undefined) continue
    const sourced = bindings.some((binding) => binding.inputs?.[input.name] !== undefined)
    if (!sourced) return { _tag: "Unsourced", input: input.name }
  }
  return { _tag: "Offered", kinds: [...new Set(bindings.map((binding) => binding.kind))] }
}
