import { ScriptsPlugin } from "@daive/plugin-scripts/shared"
import {
  catalogValueAtom,
  DaiveClient,
  type NavBadge,
  type PluginClient,
  pluginClient,
  watchAtom,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { ToolsMessages } from "../../messages.ts"
import { ToolsPlugin } from "../../shared/plugin.ts"
import type { ToolsRpcs, ToolsState } from "../../shared/rpcs.ts"
import { callsOf, type ToolCall, type ToolUser, toLookAt, usersOf } from "../model/tools.ts"

/** The client of this plugin's RPCs, on its own WebSocket. */
export const ToolsClient: PluginClient<RpcGroup.Rpcs<typeof ToolsRpcs>> = pluginClient(ToolsPlugin)

/** My tools and my scripts, followed live; subscribed again when the connection comes back. */
export const toolsAtom = watchAtom(ToolsClient, "WatchTools", undefined).pipe(Atom.keepAlive)

/** The state once read, `null` before. */
export const toolsValueAtom = Atom.make((get): ToolsState | null => {
  const result = get(toolsAtom)
  return AsyncResult.isSuccess(result) ? result.value : null
})

/**
 * The sidebar's count: every tool, in the tone of what waits for me when one needs a look; a mark
 * instead while they cannot be read.
 */
export const toolsBadgeAtom = Atom.make((get): NavBadge | null => {
  const result = get(toolsAtom)
  if (AsyncResult.isSuccess(result)) {
    const count = result.value.tools.filter(toLookAt).length
    return count === 0
      ? { count: result.value.tools.length, tone: "neutral" }
      : { count, tone: "waiting" }
  }
  return AsyncResult.isFailure(result)
    ? { count: 0, tone: "neutral", unreadable: ToolsMessages.text("page.error") }
    : null
})

export const saveToolAtom = ToolsClient.mutation("SaveTool")
export const acceptToolAtom = ToolsClient.mutation("AcceptTool")
export const deleteToolAtom = ToolsClient.mutation("DeleteTool")

/** Scripts' own save: an example's script is saved by me, there, like any script of mine. */
export const saveScriptAtom = pluginClient(ScriptsPlugin).mutation("SaveScript")

/** How many runs of my scripts are read to find the calls among them. */
const RUNS_READ = 200

/** The last runs of my scripts, whoever launched them. */
const scriptRunsAtom = watchAtom(DaiveClient, "WatchRuns", {
  subject: "script:",
  limit: RUNS_READ,
}).pipe(Atom.keepAlive)

/** Every tool's calls kept, the latest first, by the tool's name. */
export const callsAtom = Atom.make((get): ReadonlyMap<string, ReadonlyArray<ToolCall>> => {
  const runs = get(scriptRunsAtom)
  return callsOf(AsyncResult.isSuccess(runs) ? runs.value : [])
})

/** The actions that name each tool, by the tool's name. */
export const usersAtom = Atom.make(
  (get): ReadonlyMap<string, ReadonlyArray<ToolUser>> =>
    usersOf(get(catalogValueAtom)?.launchables ?? []),
)

/** What the reference `text` names, as the launch dialog reads it; nothing for an empty one. */
export const parsedTargetsAtom = Atom.family((text: string) =>
  DaiveClient.query("ListParsedTargets", { text }),
)
