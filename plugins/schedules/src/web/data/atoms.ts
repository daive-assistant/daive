import { PRESENCE_DAYS, WATCH_FIRINGS_LIMIT } from "@daive/sdk/contracts"
import {
  automationsAtom,
  catalogValueAtom,
  clockAtom,
  DaiveClient,
  type NavBadge,
  type PluginClient,
  pluginClient,
  watchAtom,
  workspacesAtom,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { ScheduleMessages } from "../../messages.ts"
import { SchedulesPlugin } from "../../shared/plugin.ts"
import { PLUGIN_ID } from "../../shared/routes.ts"
import type { ScheduleRpcs } from "../../shared/rpcs.ts"
import type { EditorDraft } from "../model/editor.ts"
import { stateContextOf, stateOf, waitsForMe } from "../model/state.ts"

export { PLUGIN_ID }

/** How many of a schedule's last runs its pane reads. */
const LAST_RUNS = 20

/** How many runs of every schedule the agenda reads: today's, the newest first. */
const AGENDA_RUNS = 500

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

/** My drafts of new schedules, the latest change first. */
export const scheduleDraftsAtom = watchAtom(ScheduleClient, "WatchScheduleDrafts", undefined)

/** The draft `id` as its file is now: Claude writes in it while I look. */
export const scheduleDraftFileAtom = Atom.family((id: string) =>
  watchAtom(ScheduleClient, "WatchScheduleDraft", { id }),
)
export const createScheduleDraftAtom = ScheduleClient.mutation("CreateScheduleDraft")
export const writeScheduleDraftAtom = ScheduleClient.mutation("WriteScheduleDraft")
export const discardScheduleDraftAtom = ScheduleClient.mutation("DiscardScheduleDraft")
export const promoteScheduleDraftAtom = ScheduleClient.mutation("PromoteScheduleDraft")
export const openAuthorAtom = ScheduleClient.mutation("OpenAuthor")

/** What the editor holds while I am elsewhere. */
export interface EditorState {
  readonly draft: EditorDraft
  /** The sections I touched: a new schedule shows their problems only. */
  readonly touched: ReadonlyArray<string>
  /** Show every problem: I asked to create it as it is. */
  readonly showAll: boolean
}

/** What the editor of `edit:<name>` or `draft:<id>` holds; `null` until I change something. */
export const editorStateAtom = Atom.family((_key: string) =>
  Atom.make<EditorState | null>(null).pipe(Atom.keepAlive),
)

/**
 * The firings of every schedule's rule since `after` (today's midnight), each with its due time
 * (`Firing.due`), the newest first: what the agenda shows above « now ».
 */
export const firingsAtom = Atom.family((after: number) =>
  watchAtom(DaiveClient, "WatchFirings", {
    owner: PLUGIN_ID,
    after,
    limit: WATCH_FIRINGS_LIMIT,
  }),
)

/**
 * The runs every schedule's rule launched, the newest first: the agenda joins them to its firings,
 * the list says each schedule's last one.
 */
export const agendaRunsAtom = watchAtom(DaiveClient, "WatchRuns", {
  rule: { owner: PLUGIN_ID },
  limit: AGENDA_RUNS,
})

/** `ListPresence`, read once for each change of the clock's presence (`presenceChangedAt`). */
const presenceAtChangeAtom = Atom.family((_changedAt: number | null) =>
  DaiveClient.query("ListPresence", { days: PRESENCE_DAYS }),
)

/**
 * When Daive ran over the last two weeks (`ListPresence`), the oldest first: read again when a
 * span of presence begins (`presenceChangedAt` of `clockAtom`), not each time the current one
 * grows.
 */
export const presenceAtom = Atom.make((get) => {
  const clock = get(clockAtom)
  const changedAt = AsyncResult.isSuccess(clock) ? clock.value.presenceChangedAt : null
  return get(presenceAtChangeAtom(changedAt))
})

/** My preferences, for the pause of the automations (Settings › Automations). */
export const preferencesAtom = watchAtom(DaiveClient, "WatchPreferences", undefined)

/**
 * The badge of Schedules in the menu: how many « Asks first again » and « Needs my approval »,
 * none when none; a mark when the schedules cannot be read.
 */
export const schedulesBadgeAtom = Atom.make((get): NavBadge | null => {
  const schedules = get(schedulesAtom)
  if (AsyncResult.isFailure(schedules)) {
    return { count: 0, tone: "waiting", unreadable: ScheduleMessages.text("list.errorTitle") }
  }
  if (!AsyncResult.isSuccess(schedules)) return null
  const automations = get(automationsAtom)
  const catalog = get(catalogValueAtom)
  const workspaces = get(workspacesAtom)
  const rules = AsyncResult.isSuccess(automations)
    ? automations.value.rules.filter((rule) => rule.owner === PLUGIN_ID)
    : null
  const sources = {
    rules,
    launchables: catalog?.launchables ?? null,
    workspaces: AsyncResult.isSuccess(workspaces) ? workspaces.value : null,
    now: Date.now(),
  }
  const count = schedules.value.filter((entry) =>
    waitsForMe(stateOf(entry, stateContextOf(entry, sources))),
  ).length
  return count === 0 ? null : { count, tone: "waiting" }
})
