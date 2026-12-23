import { useNow } from "@daive/sdk/ui"
import { automationsAtom, catalogAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { agentIn, followProblemOf, type WatchView } from "../../shared/index.ts"
import { joinedAtom, queueAtom, watchRunsAtom } from "../data/slack.ts"
import { countOf, nameOf, ruleOfChannel, startOf, statusOf } from "../model/watch.ts"

const readOf = <A>(read: AsyncResult.AsyncResult<A, unknown>): A | null =>
  AsyncResult.isSuccess(read) ? read.value : null

/** Where a channel I follow stands now. `placed`: Slack said where I am. */
export const useWatch = (watch: WatchView, placed: boolean) => {
  const automations = readOf(useAtomValue(automationsAtom))
  const runs = readOf(useAtomValue(watchRunsAtom(watch.channel)))
  const queue = readOf(useAtomValue(queueAtom))
  const place = readOf(useAtomValue(joinedAtom))?.find((one) => one.id === watch.channel)
  const catalog = readOf(useAtomValue(catalogAtom))
  const agent = catalog === null ? undefined : agentIn(catalog.launchables, watch.agent)
  const problem = agent === undefined ? null : followProblemOf(agent)
  const now = useNow()
  const rule = ruleOfChannel(automations, watch.channel)
  const firings = automations?.firings ?? []
  return {
    now,
    name: nameOf(watch, place, rule ?? undefined),
    /** The channel as Slack says it; `undefined` before it did, or once I left it. */
    place,
    status: statusOf(watch, {
      rule,
      firings,
      runs: runs ?? undefined,
      queue,
      problem,
      placed,
      now,
    }),
    start: startOf(rule),
    /** How many messages the brief was made from, while the core still tells it. */
    read: watch.brief === null ? null : countOf(firings, watch.brief.run),
  }
}
