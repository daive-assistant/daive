import { isWorkAlive, sessionWorkId, type Text, type WorkNode } from "@daive/sdk/contracts"
import { failureTextOf, workAtom } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useMemo } from "react"
import { stopWorkAtom } from "../../data/work.ts"

const NO_NODES: ReadonlyArray<WorkNode> = []

/**
 * What « Stop everything » stops in the session `id` (`StopWork` on each): the answer under way
 * (the session's node), and every piece of work right under it that still goes on, each taking
 * what it started with it. `count` is how many; `run` gives back why one could not be stopped,
 * `null` when all were.
 */
export const useStopEverything = (
  id: string,
): { readonly count: number; readonly run: () => Promise<Text | null> } => {
  const root = useMemo(() => ({ _tag: "Session", id }) as const, [id])
  const result = useAtomValue(workAtom(root))
  const stop = useAtomSet(stopWorkAtom, { mode: "promiseExit" })
  const nodes = AsyncResult.isSuccess(result) ? [...result.value.values()] : NO_NODES
  const self = sessionWorkId(id)
  const stoppable = nodes.filter(
    (node) =>
      (node.id === self || node.parent === self) &&
      isWorkAlive(node.state) &&
      node.can.includes("stop"),
  )
  const ids = stoppable.map((node) => node.id)
  return {
    count: ids.length,
    run: async () => {
      const exits = await Promise.all(ids.map((node) => stop({ payload: { id: node } })))
      for (const exit of exits) {
        const failure = failureTextOf(exit)
        if (failure !== null) return failure
      }
      return null
    },
  }
}
