import {
  keyedAfter,
  parseTargetKey,
  type RunStepRead,
  type RunStepView,
  type TargetRef,
  targetKey,
} from "@daive/sdk/contracts"
import { DaiveClient, reconnecting, runAtom, watchStream } from "@daive/sdk/web"
import { Option, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { withAsks } from "../model/asks.ts"
import { copyIsKept } from "../model/copy.ts"
import { WorkflowsClient } from "./atoms.ts"

/** The heads of a run, by key. */
export type RunHeads = ReadonlyMap<string, RunStepView>

const NO_HEADS: RunHeads = new Map()

const stepsByRun = Atom.family((run: string) =>
  DaiveClient.runtime.atom(
    reconnecting(watchStream(DaiveClient, "WatchRunSteps", { run })).pipe(
      Stream.scan(
        (): RunHeads => NO_HEADS,
        (held, change) => keyedAfter(held, change),
      ),
      // The seed is not what the server said: the steps are read once its first reset came.
      Stream.drop(1),
    ),
  ),
)

/**
 * The heads of the step journal of `run` (`WatchRunSteps`), by key: each change folded onto what
 * was held (`keyedAfter`), a reset forgetting it, so that a stream subscribed again starts right.
 * A head that did not change stays the very object it was. Initial until the server's first reset.
 */
export const runStepsAtom = (run: string) => stepsByRun(run)

const headsByRun = Atom.family((run: string) =>
  Atom.make((get): RunHeads | null => {
    const result = get(stepsByRun(run))
    if (AsyncResult.isSuccess(result)) {
      const read = get(runAtom(run))
      return AsyncResult.isSuccess(read) ? withAsks(result.value, read.value.waits) : result.value
    }
    if (AsyncResult.isFailure(result)) {
      return Option.match(result.previousSuccess, {
        onNone: () => null,
        onSome: (success) => success.value,
      })
    }
    return null
  }),
)

/**
 * The heads of `run` as they were last read, a step whose question waits for me told so; `null` before the first read, or when it
 * failed.
 */
export const runHeadsAtom = (run: string): Atom.Atom<RunHeads | null> => headsByRun(run)

const SEP = "\u0000"

const stepByKey = Atom.family((both: string) => {
  const at = both.indexOf(SEP)
  return DaiveClient.query("ReadRunStep", { run: both.slice(0, at), key: both.slice(at + 1) })
})

/** The head and the values of the step `key` of `run` (`ReadRunStep`), read when it is asked. */
export const stepAtom = (run: string, key: string) => stepByKey(`${run}${SEP}${key}`)

const workflowByRun = Atom.family((run: string) => {
  const copy = WorkflowsClient.query("ReadRunWorkflow", { run })
  return Atom.make((get) => {
    const read = get(runAtom(run))
    const status = AsyncResult.isSuccess(read) ? read.value.status : null
    return copyIsKept(status, get(stepsByRun(run))) ? get(copy) : AsyncResult.initial(true)
  })
})

/**
 * The frozen copy of the workflow `run` runs (`ReadRunWorkflow`), asked once the run has written
 * it (`copyIsKept`): its page opens as I launch it, and the read is never made twice.
 */
export const runWorkflowAtom = (run: string) => workflowByRun(run)

/** What every kind of target makes of `text`: a reference (`team/api!42`), an address. */
export const parsedTargetsAtom = Atom.family((text: string) =>
  DaiveClient.query("ListParsedTargets", { text }),
)

/** Stops a run (the core's `StopRun`): it ends `cancelled`. */
export const stopRunAtom = DaiveClient.mutation("StopRun")

const followedByTarget = Atom.family((key: string) => {
  const lookup = DaiveClient.query("ListTargets", {
    refs: [parseTargetKey(key) ?? { kind: key, id: "" }],
  })
  return Atom.make((get): boolean | null => {
    const result = get(lookup)
    if (!AsyncResult.isSuccess(result)) return null
    const found = result.value[0]
    return found === undefined ? null : found._tag === "Found"
  })
})

/**
 * Whether the target `ref` is read from its kind's data (`ListTargets` finds it): a wait on its
 * state can only watch one that is. `null` while it is not known.
 */
export const followedAtom = (ref: TargetRef): Atom.Atom<boolean | null> =>
  followedByTarget(targetKey(ref))

const valuesByKeys = Atom.family((both: string) =>
  Atom.make((get) => {
    const [run, keys] = JSON.parse(both) as [string, ReadonlyArray<string>]
    const read = new Map<string, RunStepRead>()
    for (const key of keys) {
      const result = get(stepAtom(run, key))
      if (AsyncResult.isSuccess(result)) read.set(key, result.value)
    }
    return read as ReadonlyMap<string, RunStepRead>
  }),
)

/**
 * The heads and values of the steps `keys` of `run`, as far as they are read (`ReadRunStep`): a
 * step not read yet, or that never ran, is not there.
 */
export const stepValuesAtom = (run: string, keys: ReadonlyArray<string>) =>
  valuesByKeys(JSON.stringify([run, keys]))
