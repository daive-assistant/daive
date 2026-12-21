import {
  type EventData,
  type EventScope,
  type LaunchedBy,
  outputFormKey,
  type Run,
  type RunStatus,
  VALUE_LIMITS,
} from "@daive/sdk/contracts"
import { fitData } from "./eventData.ts"

/**
 * The chain a run's tree is part of, from how its top run was launched: a saved rule fired on the
 * event `cause`, `depth` rules deep. Nothing for a tree no rule launched.
 */
export const chainOf = (top: LaunchedBy | undefined): Pick<EventScope, "cause" | "depth"> =>
  top?._tag === "Rule" ? { cause: top.event, depth: top.depth } : {}

/** The id of the top of `run`'s tree, found through the parents of `all`, 20 deep at most. */
export const rootOf = (all: ReadonlyMap<string, Run>, run: Run): string => {
  let root = run.id
  let parent = run.parent
  for (let depth = 0; parent !== null && depth < 20; depth++) {
    root = parent
    parent = all.get(parent)?.parent ?? null
  }
  return root
}

/**
 * The scope of what happens in `run`: the run, the top of its tree (`rootOf`) and the chain the
 * top run is part of.
 */
export const runScopeOf = (
  all: ReadonlyMap<string, Run>,
  run: Run,
): Pick<EventScope, "run" | "root" | "cause" | "depth" | "shadow"> => {
  const root = rootOf(all, run)
  const top = root === run.id ? run : all.get(root)
  // What a dry run, or a step of one, makes happen fires no rule.
  const shadow = run.grant.shadow || top?.grant.shadow === true
  return { run: run.id, root, ...chainOf(top?.launchedBy), ...(shadow ? { shadow: true } : {}) }
}

/** An event of a run the core records (`core.run.*`). */
export interface RunEvent {
  readonly name: string
  /** Cut to fit an event (`fitData`): it says `truncated` when something was. */
  readonly data: EventData
  /** The run its scope names: the run itself, or its parent for a step's launch and return. */
  readonly about: string
}

const STARTED: ReadonlyArray<RunStatus> = ["preparing", "running"]
const ENDED: ReadonlyArray<RunStatus> = ["succeeded", "failed", "cancelled"]
const WITH_REASON: ReadonlyArray<RunStatus> = ["failed", "cancelled", "interrupted"]

/** Why it stopped, when it says so: the limit it reached, or its error (a key, or the words of who wrote it). */
const reasonOf = (run: Run): string | null => {
  if (run.limit !== null) return `limit.${run.limit}`
  if (run.error === null || !WITH_REASON.includes(run.status)) return null
  return "literal" in run.error ? run.error.literal : run.error.key
}

/**
 * What every event of `run` says of it (`CORE_EVENT_KINDS`). Its targets are references, as many
 * as a list holds (`VALUE_LIMITS.list`): a run on more still says what happened to it.
 */
export const runDataOf = (run: Run): EventData => {
  const reason = reasonOf(run)
  return {
    run: run.id,
    action: run.subject.name,
    actionKind: run.subject.kind,
    targets: Object.values(run.targets)
      .flat()
      .slice(0, VALUE_LIMITS.list)
      .map((target) => ({ kind: target.kind, id: target.id, label: target.label })),
    status: run.status,
    ...(run.parent === null ? {} : { parent: run.parent }),
    ...(reason === null ? {} : { reason }),
  }
}

/**
 * Its outputs, when it has some: untyped, cut with the rest of the data when too long; and how its
 * action drew them (`outputForm`), when it drew some.
 */
const outputsOf = (run: Run): EventData => ({
  ...(Object.keys(run.outputs).length === 0 ? {} : { outputs: run.outputs }),
  ...(run.outputForm === null ? {} : { outputForm: outputFormKey(run.outputForm.form) }),
})

/**
 * The events of `after` becoming what it is, `before` being what it was (`undefined` for a new
 * run), in the order they happened:
 * - a new step says `childLaunched` to its parent;
 * - entering a status: `queued`; `started` out of the queue (or put under way), `resumed` out of a
 *   wait or an interruption; `waiting`; `succeeded`, `failed`, `cancelled`; `interrupted`, or
 *   `paused` when I paused it;
 * - `waitingForMe` when it starts waiting for me, `abandoned` when I abandon it;
 * - a step that ended says `returned` to its parent.
 */
export const runEventsOf = (before: Run | undefined, after: Run): ReadonlyArray<RunEvent> => {
  const happened: Array<RunEvent> = []
  const was = before?.status
  const is = after.status
  const entered = was !== is
  const data = runDataOf(after)
  const self = (name: string, more: EventData = {}) =>
    happened.push({
      name: `core.run.${name}`,
      data: fitData({ ...data, ...more }),
      about: after.id,
    })
  const toParent = (parent: string, name: string, more: EventData = {}) =>
    happened.push({ name: `core.run.${name}`, data: fitData({ ...data, ...more }), about: parent })

  if (before === undefined && after.parent !== null) toParent(after.parent, "childLaunched")
  if (entered) {
    if (is === "queued") self("queued")
    else if (STARTED.includes(is)) {
      if (was === undefined || was === "queued") self("started")
      else if (was === "waiting" || was === "interrupted") self("resumed")
    } else if (is === "waiting") self("waiting")
    else if (is === "succeeded") self("succeeded", outputsOf(after))
    else if (is === "failed") self("failed")
    else if (is === "cancelled") self("cancelled")
    else if (is === "interrupted") self(after.paused ? "paused" : "interrupted")
  }
  if (is === "waiting" && after.waitingForMe && !(was === "waiting" && before?.waitingForMe)) {
    self("waitingForMe")
  }
  if (after.abandoning && before?.abandoning !== true) self("abandoned")
  if (entered && after.parent !== null && ENDED.includes(is)) {
    toParent(after.parent, "returned", outputsOf(after))
  }
  return happened
}
