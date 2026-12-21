import { type PluginClient, pluginClient, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { WorkflowsPlugin } from "../../shared/plugin.ts"
import type { WorkflowRpcs } from "../../shared/rpcs.ts"

/** The plugin's id: its pages are under `/p/workflows`. */
export const PLUGIN_ID = "workflows"

/** The client of this plugin's RPCs, on its own WebSocket. */
export const WorkflowsClient: PluginClient<RpcGroup.Rpcs<typeof WorkflowRpcs>> =
  pluginClient(WorkflowsPlugin)

/** Every workflow, followed live; subscribed again when the connection comes back. */
export const workflowsAtom = watchAtom(WorkflowsClient, "WatchWorkflows", undefined).pipe(
  Atom.keepAlive,
)

export const deleteWorkflowAtom = WorkflowsClient.mutation("DeleteWorkflow")
