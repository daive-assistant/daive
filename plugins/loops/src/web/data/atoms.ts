import { type PluginClient, pluginClient, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { LoopsPlugin } from "../../shared/plugin.ts"
import type { LoopRpcs } from "../../shared/rpcs.ts"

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
