import { WORKSPACE_KIND } from "@daive/sdk/contracts"
import {
  DaiveClient,
  type NavBadge,
  type PluginClient,
  pluginClient,
  watchAtom,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { LoopsPlugin } from "../../shared/plugin.ts"
import { type LoopRpcs, RUNS_LISTED } from "../../shared/rpcs.ts"
import type { Typed } from "../model/form.ts"
import { asksMe } from "../model/list.ts"

/** The plugin's id: its pages are under `/p/loops`. */
export const PLUGIN_ID = LoopsPlugin.id

/** The client of the loops' RPCs, on its own WebSocket. */
export const LoopsClient: PluginClient<RpcGroup.Rpcs<typeof LoopRpcs>> = pluginClient(LoopsPlugin)

/**
 * The rounds of the run `run` (`WatchLoopRun`), at once then on every change, subscribed again
 * once the connection is back (`watchAtom` wraps it in `reconnecting`); `null`: no longer kept.
 */
export const loopRunAtom = Atom.family((run: string) =>
  watchAtom(LoopsClient, "WatchLoopRun", { run }),
)

/** The key of `roundOutputAtom`: the run and the round. */
export const roundKeyOf = (run: string, n: number): string => JSON.stringify([run, n])

/** What the check said after a round (`ReadRoundOutput`), read when its line opens. */
export const roundOutputAtom = Atom.family((key: string) => {
  const [run, n] = JSON.parse(key) as [string, number]
  return LoopsClient.query("ReadRoundOutput", { run, n })
})

/** My order to a loop: `now` (do not wait any longer) or `goOn` (what its wait offers). */
export const orderLoopAtom = LoopsClient.mutation("OrderLoop")

/** The runs of my loops, kept or not, the latest first. */
export const loopRunsAtom = watchAtom(DaiveClient, "WatchRuns", {
  subject: "loop:",
  limit: RUNS_LISTED,
}).pipe(Atom.keepAlive)

/** The number of loops that wait for me, on the sidebar's entry; none when none does. */
export const waitingBadgeAtom = Atom.make((get): NavBadge | null => {
  const runs = get(loopRunsAtom)
  const count = AsyncResult.isSuccess(runs) ? runs.value.filter(asksMe).length : 0
  return count === 0 ? null : { count, tone: "waiting" }
})

/** What each run of a loop was launched with (its goal, its check), for its line. */
export const loopHeadsAtom = watchAtom(LoopsClient, "WatchLoopHeads", undefined).pipe(
  Atom.keepAlive,
)

/** The loops I keep, followed live. */
export const loopsAtom = watchAtom(LoopsClient, "WatchLoops", undefined).pipe(Atom.keepAlive)

export const saveLoopAtom = LoopsClient.mutation("SaveLoop")
export const deleteLoopAtom = LoopsClient.mutation("DeleteLoop")

/** The core's calls on a run: my launch, Stop, Resume. */
export const launchAtom = DaiveClient.mutation("Launch")
export const stopRunAtom = DaiveClient.mutation("StopRun")
export const resumeRunAtom = DaiveClient.mutation("ResumeRun")

/** The workspace `id` as a target of a launch, read from the core. */
export const workspaceTargetAtom = Atom.family((id: string) =>
  DaiveClient.query("ListTargets", { refs: id === "" ? [] : [{ kind: WORKSPACE_KIND, id }] }),
)

/**
 * What I typed in a form and did not save nor start, by form (a new one, one from a run, a loop I keep):
 * kept while I am elsewhere, until the tab closes. `null`: nothing.
 */
export const typedAtom = Atom.family((_form: string) =>
  Atom.make<Typed | null>(null).pipe(Atom.keepAlive),
)

/** Leaves something typed in another form: a loop just kept, whose page opens next. */
export const typeInAtom = Atom.writable(
  () => null,
  (ctx, { key, typed }: { readonly key: string; readonly typed: Typed }) =>
    ctx.set(typedAtom(key), typed),
)
