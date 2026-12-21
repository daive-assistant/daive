import { DaiveClient, type PluginClient, pluginClient, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { SchedulesPlugin } from "../../shared/plugin.ts"
import type { ScheduleRpcs } from "../../shared/rpcs.ts"

/** The plugin's id: its page is `/p/schedules`, its rules are owned by it. */
export const PLUGIN_ID = "schedules"

/** How many of a schedule's last runs its pane reads. */
const LAST_RUNS = 20

/** The client of this plugin's RPCs, on its own WebSocket. */
export const ScheduleClient: PluginClient<RpcGroup.Rpcs<typeof ScheduleRpcs>> =
  pluginClient(SchedulesPlugin)

/** Every schedule, followed live; subscribed again when the connection comes back. */
export const schedulesAtom = watchAtom(ScheduleClient, "WatchSchedules", undefined).pipe(
  Atom.keepAlive,
)

/**
 * The last runs of the schedule `name`: those its rule launched (`RunFilter.rule`), the newest
 * first. A run I launched with Run now is mine, not its rule's: it is not among them.
 */
export const scheduleRunsAtom = Atom.family((name: string) =>
  watchAtom(DaiveClient, "WatchRuns", { rule: { owner: PLUGIN_ID, id: name }, limit: LAST_RUNS }),
)

export const createScheduleAtom = ScheduleClient.mutation("CreateSchedule")
export const saveScheduleAtom = ScheduleClient.mutation("SaveSchedule")
export const setScheduleHereAtom = ScheduleClient.mutation("SetScheduleHere")
export const deleteScheduleAtom = ScheduleClient.mutation("DeleteSchedule")
