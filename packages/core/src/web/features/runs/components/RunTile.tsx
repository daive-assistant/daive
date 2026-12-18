import type { Run, Text, WorkNode } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  failureTextOf,
  PluginBoundary,
  type RunTileProps,
  RunTileView,
  runAtom,
  useSlots,
  WorkTree,
  workChildrenAtom,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useMemo } from "react"
import { runProgressAtom, stopWorkAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { asksMe, isUnknownRun } from "../model/runsModel.ts"
import { WaitList } from "./WaitView.tsx"

/** The plugins' controls of a run (`WebPlugin.runActions`), each in its own boundary. */
export const PluginRunActions = ({ run }: { readonly run: Run }) => {
  const { runActions } = useSlots()
  return runActions.map(({ plugin, value }) => (
    <PluginBoundary key={value.id} plugin={plugin}>
      <value.component run={run} />
    </PluginBoundary>
  ))
}

/** Stops a node of the tree of work (`StopWork`): `null` once stopped, else why it could not. */
const useStopWork = (): ((node: WorkNode) => Promise<Text | null>) => {
  const stop = useAtomSet(stopWorkAtom, { mode: "promiseExit" })
  return async (node) => failureTextOf(await stop({ payload: { id: node.id } }))
}

/**
 * What the run `run` started, as a tree (`WatchWork` of its root): its steps, its sessions and
 * their tasks, the run itself left out (its page or its tile already shows it). Each row stops
 * with `x` twice, as the tree says.
 */
export const RunWorkTree = ({ run, label }: { readonly run: string; readonly label: string }) => {
  const root = useMemo(() => ({ _tag: "Run", id: run }) as const, [run])
  // The run's own node, or its session's when that takes its place.
  const [top] = useAtomValue(workChildrenAtom(root, null))
  const onStop = useStopWork()
  return <WorkTree label={label} root={root} under={top} onStop={onStop} />
}

/** The run of a result: `undefined` while read, `null` when Daive knows none of that id. */
const runOf = (result: AsyncResult.AsyncResult<Run, unknown>): Run | null | undefined => {
  if (AsyncResult.isSuccess(result)) return result.value
  if (!AsyncResult.isFailure(result)) return undefined
  if (Option.isSome(result.previousSuccess)) return result.previousSuccess.value.value
  return isUnknownRun(Option.getOrUndefined(Cause.findErrorOption(result.cause))) ? null : undefined
}

/**
 * `Host.RunTile`: `RunTileView` wired on `runAtom` and the tree of work. What it asks me is
 * answered in place (`WaitList`); the plugins' buttons (`runActions`) come before the surface's.
 */
export const RunTile = ({ run: id, actions, fills }: RunTileProps) => {
  const result = useAtomValue(runAtom(id))
  const run = runOf(result)
  const progress = useAtomValue(runProgressAtom(id))
  const t = useT(RunsWebMessages)
  return (
    <RunTileView
      run={run}
      request={run != null && asksMe(run) ? <WaitList run={run} /> : null}
      tree={<RunWorkTree run={id} label={t("steps")} />}
      progress={progress === null ? null : RunsWebMessages.text("queue.steps", progress)}
      actions={
        <>
          {run == null ? null : <PluginRunActions run={run} />}
          {actions}
        </>
      }
      fills={fills}
    />
  )
}
