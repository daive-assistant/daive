import { DaiveClient, type PluginClient, pluginClient, watchAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { WorkflowsPlugin } from "../../shared/plugin.ts"
import type { BenchState, WorkflowRpcs } from "../../shared/rpcs.ts"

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

/** The bench's drafts not kept yet, the latest first. */
export const benchesAtom = watchAtom(WorkflowsClient, "WatchBenches", undefined).pipe(
  Atom.keepAlive,
)

/** The bench `id`, followed live: its draft, its last try, what the next one does. */
export const benchAtom = Atom.family((id: string) =>
  watchAtom(WorkflowsClient, "WatchBench", { id }),
)

/** No draft is followed while it is not made yet. */
export const noBenchAtom: Atom.Atom<AsyncResult.AsyncResult<BenchState, unknown>> = Atom.make(
  AsyncResult.initial<BenchState, unknown>(),
)

export const openBenchAtom = WorkflowsClient.mutation("OpenBench")
export const writeBenchAtom = WorkflowsClient.mutation("WriteBench")
export const keepBenchAtom = WorkflowsClient.mutation("KeepBench")
/** What I approved on this machine, by workflow: the digest of its document as it was. */
export const approvalsAtom = watchAtom(WorkflowsClient, "WatchApprovals", undefined)
export const approveWritesAtom = WorkflowsClient.mutation("ApproveWrites")
export const discardBenchAtom = WorkflowsClient.mutation("DiscardBench")
/** Claude beside the bench of a draft: its latest conversation still held, or a new one. */
export const openAuthorAtom = WorkflowsClient.mutation("OpenAuthor")

/** The last runs that ended, any action's: what « From a run » offers to start a bench from. */
export const endedRunsAtom = watchAtom(DaiveClient, "WatchRuns", {
  status: ["succeeded", "failed", "cancelled"],
  limit: 30,
})

/**
 * The last runs that ended, any action's (`Runs.list`): what `Then` reads the `≈` of each action
 * from, and which actions I launched after another.
 */
export const thenRunsAtom = watchAtom(DaiveClient, "WatchRuns", {
  status: ["succeeded", "failed", "cancelled"],
  limit: 300,
})
