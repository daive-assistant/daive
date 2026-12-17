import { ANY_KIND, type Binding, effectiveBindings, type TargetRef } from "@daive/sdk/contracts"
import { rankOptions } from "@daive/sdk/ui"
import type { AgentEntry } from "../../shared/rpcs.ts"

/** What follows `@` to reach my agents: `@agent-fix-ci`. */
export const AGENT_PREFIX = "agent-"

/** An agent the `@agent-` list offers: its file decodes. */
export type MentionedAgent = AgentEntry & { readonly document: NonNullable<AgentEntry["document"]> }

/**
 * The agents `@agent-<query>` offers, best first: by their key (what follows `agent-`), then by
 * their title. A file that is not an agent is left out.
 */
export const agentsFor = (
  entries: ReadonlyArray<AgentEntry>,
  query: string,
): ReadonlyArray<MentionedAgent> =>
  rankOptions(
    entries
      .filter((entry): entry is MentionedAgent => entry.document !== null)
      .map((entry) => ({ entry, label: entry.name, keywords: [entry.document.label] })),
    query,
  ).map(({ option }) => option.entry)

/**
 * The target the agent is launched on from a session: the first of what the session works on
 * (its run's targets, its worktree, its workspace) that one of its bindings takes; none when no
 * binding takes any, and the launch dialog asks.
 */
export const launchTargetsOf = (
  bindings: ReadonlyArray<Binding>,
  targets: ReadonlyArray<TargetRef>,
): ReadonlyArray<TargetRef> => {
  const kinds = effectiveBindings(bindings).map((binding) => binding.kind)
  const taken = targets.find((target) => kinds.includes(target.kind) || kinds.includes(ANY_KIND))
  return taken === undefined ? [] : [taken]
}
