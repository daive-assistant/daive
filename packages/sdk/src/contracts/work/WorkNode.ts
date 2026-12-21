import { Schema } from "effect"
import { Text } from "../values/Text.ts"
import { WorkKind, WorkState } from "./WorkState.ts"

/**
 * The tree of the work under way (`WatchWork`): a projection of the runs, the sessions, their tasks
 * and my commands, never kept. Every surface reads the same nodes.
 */

/**
 * What a node is, by its id:
 * - `run:<run>`; `session:<session>`;
 * - `task:<session>/<task>`, a task of a session, and `task:<session>/command`, the command I run
 *   myself in it;
 * - `step:<run>/<key>`, a step of a run's journal (`RunStepHead`) that no child run does.
 */
export type WorkId =
  | `run:${string}`
  | `session:${string}`
  | `task:${string}/${string}`
  | `step:${string}`

/** The parts of a node's id (`workRefOf`). */
export type WorkRef =
  | { readonly _tag: "Run"; readonly id: string }
  | { readonly _tag: "Session"; readonly id: string }
  | { readonly _tag: "Task"; readonly session: string; readonly task: string }
  | { readonly _tag: "Command"; readonly session: string }
  | { readonly _tag: "Step"; readonly id: string }

/** The task part of the id of the command I run myself in a session. */
export const COMMAND_TASK = "command"

export const runWorkId = (run: string): WorkId => `run:${run}`
export const sessionWorkId = (session: string): WorkId => `session:${session}`
export const taskWorkId = (session: string, task: string): WorkId => `task:${session}/${task}`
export const commandWorkId = (session: string): WorkId => taskWorkId(session, COMMAND_TASK)
/** The node of the step `key` of the run `run`'s journal. */
export const stepWorkId = (run: string, key: string): WorkId => `step:${run}/${key}`

/**
 * The parts of `id`, or `null` when it is none of the shapes of `WorkId`: never trusted further
 * than that, the node itself is looked up again. A session's id holds no `/`.
 */
export const workRefOf = (id: string): WorkRef | null => {
  const at = id.indexOf(":")
  if (at <= 0) return null
  const prefix = id.slice(0, at)
  const rest = id.slice(at + 1)
  if (rest === "") return null
  switch (prefix) {
    case "run":
      return { _tag: "Run", id: rest }
    case "session":
      return rest.includes("/") ? null : { _tag: "Session", id: rest }
    case "step":
      return { _tag: "Step", id: rest }
    case "task": {
      const slash = rest.indexOf("/")
      if (slash <= 0 || slash === rest.length - 1) return null
      const session = rest.slice(0, slash)
      const task = rest.slice(slash + 1)
      return task === COMMAND_TASK ? { _tag: "Command", session } : { _tag: "Task", session, task }
    }
    default:
      return null
  }
}

/** What I can do on a node: stop it, send what it waits on to the background, retry, move it. */
export const WorkCan = Schema.Literals(["stop", "background", "retry", "move"])
export type WorkCan = typeof WorkCan.Type

/** How much a node used: a session knows its cost, a task its tokens, never both. */
export const WorkUsage = Schema.Struct({
  tokens: Schema.NullOr(Schema.Number),
  costUsd: Schema.NullOr(Schema.Number),
})
export type WorkUsage = typeof WorkUsage.Type

/** One piece of work: a run, a session, a task of a session, my command, a step. */
export const WorkNode = Schema.Struct({
  /** `WorkId`. */
  id: Schema.String,
  /** The node it is under; `null`: a root (its parent unknown or out of sight). */
  parent: Schema.NullOr(Schema.String),
  kind: WorkKind,
  /** Its name: a run's label, a session's title, a task's label (as a literal), my command. */
  title: Text,
  /** The command, the agent's type. */
  detail: Schema.NullOr(Text),
  state: WorkState,
  /** Why it is in its state, when that says more: "Running pnpm test", "Asks to use Bash". */
  why: Schema.NullOr(Text),
  startedAt: Schema.Number,
  endedAt: Schema.NullOr(Schema.Number),
  progress: Schema.NullOr(Schema.Struct({ done: Schema.Number, total: Schema.Number })),
  usage: Schema.NullOr(WorkUsage),
  /** Its page in Daive, or `null`. */
  href: Schema.NullOr(Schema.String),
  can: Schema.Array(WorkCan),
})
export type WorkNode = typeof WorkNode.Type

/** Whether a node in `state` still lives: it has not ended. */
export const isWorkAlive = (state: WorkState): boolean =>
  state === "held" || state === "working" || state === "needsMe" || state === "waiting"

/**
 * What a tree is watched from:
 * - `Session`, `Run`: all there is under it;
 * - `Workspace`: what lives in it and what ended there less than a day ago;
 * - `Live`: what lives, what ended less than `recentMs` ago (10 s by default), and their
 *   ancestors.
 */
export const WorkRoot = Schema.TaggedUnion({
  Session: { id: Schema.String },
  Run: { id: Schema.String },
  Workspace: { id: Schema.String },
  Live: { recentMs: Schema.optionalKey(Schema.Number) },
})
export type WorkRoot = typeof WorkRoot.Type

/** How long a node that ended stays in `Live` when the root does not say. */
export const LIVE_RECENT_MS = 10_000

/** How long a node that ended stays under a `Workspace`. */
export const WORKSPACE_RECENT_MS = 24 * 60 * 60 * 1_000

/** The most nodes a stream of the tree holds: what lives first, then the most recent. */
export const WORK_NODES_AT_MOST = 500

/** The ids of the node `id` and of every node under it in `nodes`; none when it is not there. */
export const workUnder = (
  nodes: ReadonlyMap<string, Pick<WorkNode, "id" | "parent">>,
  id: string,
): ReadonlySet<string> => {
  const children = new Map<string, Array<string>>()
  for (const node of nodes.values()) {
    if (node.parent === null) continue
    const list = children.get(node.parent) ?? []
    list.push(node.id)
    children.set(node.parent, list)
  }
  const found = new Set<string>()
  const todo = nodes.has(id) ? [id] : []
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    if (found.has(next)) continue
    found.add(next)
    todo.push(...(children.get(next) ?? []))
  }
  return found
}

/**
 * How many tasks live among `nodes` (my own commands left out): what closes with the processes of
 * their sessions, which the Stop and the Pause of a run count over its tree (`WatchWork` of `Run`).
 */
export const liveTasksOf = (nodes: Iterable<Pick<WorkNode, "id" | "state">>): number => {
  let count = 0
  for (const node of nodes) {
    if (workRefOf(node.id)?._tag === "Task" && isWorkAlive(node.state)) count += 1
  }
  return count
}
