import {
  DaiveClient,
  type NavBadge,
  type PluginClient,
  pluginClient,
  watchAtom,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { AgentMessages } from "../../messages.ts"
import type { Subscription } from "../../shared/document.ts"
import { AgentsPlugin } from "../../shared/plugin.ts"
import type { AgentRpcs } from "../../shared/rpcs.ts"
import type { Draft } from "../model/editor.ts"
import { AGENT_KIND } from "../model/list.ts"

/** The plugin's id: its pages are under `/p/agents`. */
export const PLUGIN_ID = "agents"

/**
 * The client of this plugin's RPCs, on its own WebSocket. Its type is written: inferred, so many
 * RPCs are more than a declaration file holds.
 */
export const AgentClient: PluginClient<RpcGroup.Rpcs<typeof AgentRpcs>> = pluginClient(AgentsPlugin)

/** Every agent, followed live; subscribed again when the connection comes back. */
export const agentsAtom = watchAtom(AgentClient, "WatchAgents", undefined).pipe(Atom.keepAlive)

/**
 * The sidebar's count: every agent saved. While the agents cannot be read, a mark says so instead
 * of a stale count.
 */
export const agentsBadgeAtom = Atom.make((get): NavBadge | null => {
  const result = get(agentsAtom)
  if (AsyncResult.isSuccess(result)) return { count: result.value.length, tone: "neutral" }
  return AsyncResult.isFailure(result)
    ? { count: 0, tone: "neutral", unreadable: AgentMessages.text("list.errorTitle") }
    : null
})

/** The last runs of agents, for the list's figures and its unfolded rows. */
export const agentRunsAtom = watchAtom(DaiveClient, "WatchRuns", {
  subject: `${AGENT_KIND}:`,
  limit: 200,
}).pipe(Atom.keepAlive)

export const saveAgentAtom = AgentClient.mutation("SaveAgent")
export const deleteAgentAtom = AgentClient.mutation("DeleteAgent")

/** My drafts of new agents, followed live. */
export const agentDraftsAtom = watchAtom(AgentClient, "WatchAgentDrafts", undefined).pipe(
  Atom.keepAlive,
)

/** The draft `id` as its editor follows it: its `agent.json`, or gone. */
export const agentDraftFileAtom = Atom.family((id: string) =>
  watchAtom(AgentClient, "WatchAgentDraft", { id }),
)

export const createAgentDraftAtom = AgentClient.mutation("CreateAgentDraft")
export const writeAgentDraftAtom = AgentClient.mutation("WriteAgentDraft")
export const discardAgentDraftAtom = AgentClient.mutation("DiscardAgentDraft")
export const promoteAgentDraftAtom = AgentClient.mutation("PromoteAgentDraft")
export const openAuthorAtom = AgentClient.mutation("OpenAuthor")

/**
 * What the editor of `key` holds while I am elsewhere: `edit:<name>` or `draft:<id>`.
 * `null` until I change something; set back to `null` by a save or "Discard my changes".
 */
export interface DraftState {
  readonly draft: Draft
  /** The fields I touched: a new agent shows their issues only. */
  readonly touched: ReadonlyArray<string>
  /** A save was tried: every issue shows. */
  readonly showAll: boolean
  /** Where a new draft started: `template:<id>`, `copy:<name>`, or `null` for empty. */
  readonly origin: string | null
}

export const agentDraftAtom = Atom.family((_key: string) =>
  Atom.make<DraftState | null>(null).pipe(Atom.keepAlive),
)

/** The key of the editor of the agent `name`. */
export const draftKey = (name: string): string => `edit:${name}`

/** The key of the editor of the draft `id`, made or not: what I typed and is not written yet. */
export const fileDraftKey = (id: string): string => `draft:${id}`

/** The agent just saved: its row of the list scrolls into view and glows. */
export const savedAgentAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive)

/**
 * The kinds of event about the kinds of target `key` names (joined by `,`, as `kindsKey` writes
 * them): what a subscription of the agent may listen to. Read again when the editor opens.
 */
export const subscribableEventsAtom = Atom.family((key: string) =>
  AgentClient.query("ListSubscribableEvents", { kinds: key === "" ? [] : key.split(",") }),
)

/** The key of `subscribableEventsAtom` for the kinds of target `kinds`, in a stable order. */
export const kindsKey = (kinds: ReadonlyArray<string>): string =>
  [...new Set(kinds)].toSorted().join(",")

/**
 * The rehearsal of one subscription of an agent as the editor holds it, saved or not: `key` is
 * `rehearsalKey` of the agent, the subscription's place and the subscription itself. Not kept
 * alive: the atom of an older keystroke is unmounted, and its read with it.
 */
export const rehearsalAtom = Atom.family((key: string) => {
  const [agent, , subscription] = JSON.parse(key) as [string, number, Subscription]
  return AgentClient.query("RehearseSubscription", { agent, subscription })
})

/** The key of `rehearsalAtom` for the subscription at `index` of the agent `agent`. */
export const rehearsalKey = (agent: string, index: number, subscription: Subscription): string =>
  JSON.stringify([agent, index, subscription])
