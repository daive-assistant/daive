import {
  commandWorkId,
  isEnded,
  isSleeping,
  isWaitForMe,
  isWorkAlive,
  LIVE_RECENT_MS,
  literal,
  type RunningCommand,
  type RunStepHead,
  type RunStepState,
  type RunSummary,
  requestWaitOf,
  runWorkId,
  runWorkState,
  type Session,
  type SessionHoldup,
  SessionsMessages,
  type SessionTask,
  sessionStatusLookOf,
  sessionWorkId,
  sessionWorkState,
  stepViewsOf,
  stepWorkId,
  type Text,
  taskWorkId,
  WORK_NODES_AT_MOST,
  WORKSPACE_RECENT_MS,
  type WorkCan,
  WorkMessages,
  type WorkNode,
  type WorkRoot,
  type WorkState,
  workUnder,
} from "@daive/sdk/contracts"

/** The subject kind of the core's own action that opens a session (`runs/`'s `SESSION_KIND`). */
const SESSION_RUN_KIND = "session"

/** What a session's emitter last sent of its tasks, and what Claude waits on. */
export interface TasksOf {
  readonly tasks: ReadonlyArray<SessionTask>
  readonly holdup: SessionHoldup | null
}

/** What the tree is made of. */
export interface WorkSources {
  readonly runs: Iterable<RunSummary>
  readonly sessions: ReadonlyArray<Session>
  /** By session. */
  readonly tasks: ReadonlyMap<string, TasksOf>
  /** The command I run myself in each session, by session. */
  readonly commands: ReadonlyMap<string, RunningCommand>
  /** The heads of each run's step journal, by run then by key (`RunSteps`). */
  readonly steps: ReadonlyMap<string, ReadonlyMap<string, RunStepHead>>
}

/** The whole tree, and what a root needs that a node does not tell. */
export interface WorkTree {
  readonly nodes: ReadonlyMap<string, WorkNode>
  /** A run of the core's `session` kind that is no node: the node of its session, which takes its place. */
  readonly folded: ReadonlyMap<string, string>
  /** The workspace of each node that has one. */
  readonly workspaces: ReadonlyMap<string, string>
}

export const EMPTY_TREE: WorkTree = { nodes: new Map(), folded: new Map(), workspaces: new Map() }

const runHref = (id: string) => `/runs/${id}`

/** The state of a step's node. */
const stepStateOf = (state: RunStepState): WorkState => {
  switch (state) {
    case "sending":
      return "working"
    case "skipped":
      return "done"
    default:
      return state
  }
}

/** Why a step is in its state: its error, else what its state says more. */
const stepWhyOf = (head: RunStepHead): Text | null =>
  head.error ??
  (head.state === "sending"
    ? WorkMessages.text("stepSending")
    : head.state === "skipped"
      ? WorkMessages.text("stepSkipped")
      : null)
const sessionHref = (id: string) => `/sessions/${id}`

/** The tools whose open call is an agent's own: what it waits on is the agent working. */
const AGENT_TOOLS = new Set(["Agent", "Task"])

/** What I can do on a run in `state`: stop it while it lives. */
const canOf = (alive: boolean, more: ReadonlyArray<WorkCan> = []): ReadonlyArray<WorkCan> =>
  alive ? ["stop", ...more] : []

/** Why a run is in its state, when it says more than its word. */
const runWhyOf = (run: RunSummary, state: WorkState): Text | null => {
  if (run.status === "queued") return run.hold?.note ?? null
  if (run.status === "waiting") {
    const wait = run.waits.find(isWaitForMe) ?? run.waits[0]
    if (wait === undefined) return null
    switch (wait._tag) {
      case "Reply":
      case "Kind":
      case "Child":
        return wait.reason
      case "Limit":
        return WorkMessages.text("limited", { time: wait.until })
      default:
        return null
    }
  }
  if (state === "failed" || state === "stopped" || state === "waiting") return run.error
  return null
}

/**
 * Why a session is in its state: its first request, else Claude's limit, else what slows it down,
 * else what Claude waits on.
 */
const sessionWhyOf = (session: Session, holdup: SessionHoldup | null): Text | null => {
  const [request] = session.pending
  if (request !== undefined) {
    const wait = requestWaitOf(request)
    return wait._tag === "question"
      ? WorkMessages.text("asksQuestion")
      : wait._tag === "plan"
        ? WorkMessages.text("asksPlan")
        : WorkMessages.text("asksToUse", { tool: wait.tool })
  }
  if (session.pause != null) return WorkMessages.text("limited", { time: session.pause.until })
  if (isSleeping(session.sleep)) {
    return WorkMessages.text("asleepUntil", { time: session.sleep?.deadline ?? 0 })
  }
  const delay = session.delay
  if (delay != null) {
    return delay._tag === "Compacting"
      ? WorkMessages.text("compacting")
      : WorkMessages.text("retrying", { attempt: delay.attempt, of: delay.of })
  }
  if (holdup !== null) {
    return AGENT_TOOLS.has(holdup.tool)
      ? WorkMessages.text("agentWorking", { label: holdup.label })
      : WorkMessages.text("runningOn", { label: holdup.label })
  }
  return null
}

const taskStateOf = (task: SessionTask): WorkState =>
  task.state === "paused" ? "waiting" : task.state

const taskWhyOf = (task: SessionTask): Text | null =>
  task.retry === null
    ? null
    : task.retry.status === null
      ? SessionsMessages.text("taskRetryingPlain", {
          attempt: task.retry.attempt,
          of: task.retry.of,
        })
      : SessionsMessages.text("taskRetrying", {
          status: task.retry.status,
          attempt: task.retry.attempt,
          of: task.retry.of,
        })

/**
 * The whole tree of the work: every run, every session held, their tasks and my commands, each
 * under its parent (a parent out of sight leaves it a root: a node is never lost). A run of the
 * core's `session` kind with one session and no child is no node: its session takes its place.
 * Pure.
 */
export const workOf = (from: WorkSources): WorkTree => {
  const runs = [...from.runs]
  const byId = new Map(runs.map((run) => [run.id, run] as const))
  const withChildren = new Set(runs.flatMap((run) => (run.parent === null ? [] : [run.parent])))
  const folded = new Map<string, string>()
  for (const run of runs) {
    const [only, ...more] = run.sessions
    if (
      run.subject.kind === SESSION_RUN_KIND &&
      only !== undefined &&
      more.length === 0 &&
      !withChildren.has(run.id)
    ) {
      folded.set(run.id, sessionWorkId(only))
    }
  }
  const sessionIds = new Set(from.sessions.map((session) => session.id))

  /** The step of its parent's journal that a child run does, by the child's id. */
  const doneBy = new Map<string, RunStepHead>()
  for (const [parent, heads] of from.steps) {
    if (!byId.has(parent)) continue
    for (const head of heads.values()) {
      if (head.run !== null && byId.get(head.run)?.parent === parent) doneBy.set(head.run, head)
    }
  }

  /** The node of the block `key` of the run `run`'s journal; the run's own at the top. */
  const blockOf = (run: string, key: string | null): string =>
    key !== null && from.steps.get(run)?.has(key) === true
      ? stepWorkId(run, key)
      : (folded.get(run) ?? runWorkId(run))

  /**
   * The node a run hangs under: the block of the step it does in its parent's journal, else its
   * parent run, else the session it was launched from.
   */
  const runParentOf = (run: RunSummary): string | null => {
    if (run.parent !== null && byId.has(run.parent)) {
      const step = doneBy.get(run.id)
      return step === undefined ? blockOf(run.parent, null) : blockOf(run.parent, step.parent)
    }
    if (run.launchedBy._tag === "Session" && sessionIds.has(run.launchedBy.session)) {
      return sessionWorkId(run.launchedBy.session)
    }
    return null
  }

  const nodes = new Map<string, WorkNode>()
  const workspaces = new Map<string, string>()
  const put = (node: WorkNode, workspace: string | null) => {
    nodes.set(node.id, node)
    if (workspace !== null) workspaces.set(node.id, workspace)
  }

  for (const run of runs) {
    if (folded.has(run.id)) continue
    const waitingForMe = run.waits.some(isWaitForMe)
    const state: WorkState =
      run.status === "queued" && run.hold?.approval === true
        ? "needsMe"
        : runWorkState({ status: run.status, waitingForMe, paused: run.paused })
    put(
      {
        id: runWorkId(run.id),
        parent: runParentOf(run),
        kind: "run",
        // A step of its parent's journal gives it its title.
        title: doneBy.get(run.id)?.title ?? run.label,
        detail: run.now,
        state,
        why: runWhyOf(run, state),
        startedAt: run.startedAt ?? run.createdAt,
        endedAt: isWorkAlive(state) ? null : (run.endedAt ?? run.updatedAt),
        progress: null,
        usage: run.usage === null ? null : { tokens: null, costUsd: run.usage.costUsd },
        href: runHref(run.id),
        can: canOf(!isEnded(run.status)),
      },
      run.placement.workspace,
    )
  }

  for (const session of from.sessions) {
    const id = sessionWorkId(session.id)
    const held = from.tasks.get(session.id)
    const holdup = held?.holdup ?? null
    const tasks = held?.tasks ?? []
    const command = from.commands.get(session.id)
    const run = session.run === null ? undefined : byId.get(session.run)
    const parent =
      run === undefined ? null : folded.has(run.id) ? runParentOf(run) : runWorkId(run.id)
    const base = sessionWorkState(sessionStatusLookOf(session))
    // Its turn ended, but Claude still waits on a call, or a task of its own still lives.
    const busy =
      holdup !== null ||
      command !== undefined ||
      tasks.some((task) => task.state === "working" || task.state === "paused")
    const state: WorkState = (base === "done" || base === "stopped") && busy ? "working" : base
    const alive = isWorkAlive(state)
    put(
      {
        id,
        parent,
        kind: "session",
        title: literal(session.title),
        detail: null,
        state,
        why: sessionWhyOf(session, holdup),
        startedAt: session.createdAt,
        endedAt: alive ? null : (session.stoppedAt ?? session.updatedAt),
        progress: null,
        usage: { tokens: null, costUsd: session.costUsd },
        href: sessionHref(session.id),
        can: canOf(alive && state !== "held", holdup?.canBackground === true ? ["background"] : []),
      },
      session.workspace,
    )

    const own = new Set(tasks.map((task) => task.id))
    for (const task of tasks) {
      const taskState = taskStateOf(task)
      const taskAlive = isWorkAlive(taskState)
      put(
        {
          id: taskWorkId(session.id, task.id),
          parent:
            task.parent !== null && own.has(task.parent) ? taskWorkId(session.id, task.parent) : id,
          kind: task.kind,
          title: literal(task.label),
          detail: task.detail === null ? null : literal(task.detail),
          state: taskState,
          why: taskWhyOf(task),
          startedAt: task.startedAt,
          endedAt: taskAlive ? null : (task.endedAt ?? task.startedAt),
          progress: null,
          usage: task.usage === null ? null : { tokens: task.usage.tokens, costUsd: null },
          href: sessionHref(session.id),
          can: canOf(taskAlive),
        },
        session.workspace,
      )
    }

    if (command !== undefined) {
      put(
        {
          id: commandWorkId(session.id),
          parent: id,
          kind: "shell",
          title: literal(command.command),
          detail: null,
          state: "working",
          why: null,
          startedAt: command.startedAt,
          endedAt: null,
          progress: null,
          usage: null,
          href: sessionHref(session.id),
          can: ["stop"],
        },
        session.workspace,
      )
    }
  }

  // The steps of each run's journal, but those a child run does: that run's node stands for it.
  for (const [id, heads] of from.steps) {
    const run = byId.get(id)
    if (run === undefined) continue
    const views = stepViewsOf(heads)
    for (const head of heads.values()) {
      if (head.run !== null && doneBy.get(head.run) === head) continue
      const state = stepStateOf(head.state)
      const progress = views.get(head.key)?.progress ?? null
      put(
        {
          id: stepWorkId(id, head.key),
          parent: blockOf(id, head.parent === head.key ? null : head.parent),
          kind: "step",
          title: head.title,
          detail: head.detail,
          state,
          why: stepWhyOf(head),
          startedAt: head.startedAt,
          endedAt: isWorkAlive(state) ? null : (head.endedAt ?? head.startedAt),
          progress: progress === null ? null : { done: progress.done, total: progress.total },
          usage: head.costUsd === null ? null : { tokens: null, costUsd: head.costUsd },
          href: runHref(id),
          can: [],
        },
        run.placement.workspace,
      )
    }
  }

  return { nodes: busyParents(cutCycles(nodes)), folded, workspaces }
}

/**
 * A node that waits on the world while one of its children works reads `working`, and so on up:
 * a run waiting on its step, a block waiting on its child run.
 */
const busyParents = (nodes: Map<string, WorkNode>): Map<string, WorkNode> => {
  const working = [...nodes.values()].filter((node) => node.state === "working")
  for (const node of working) {
    let at = node.parent === null ? undefined : nodes.get(node.parent)
    while (at !== undefined && at.state === "waiting") {
      const busy: WorkNode = { ...at, state: "working" }
      nodes.set(at.id, busy)
      at = busy.parent === null ? undefined : nodes.get(busy.parent)
    }
  }
  return nodes
}

/**
 * The tree with no loop: a node whose ancestors lead back to it becomes a root, the oldest of the
 * loop first, and a parent that is no node leaves its child a root.
 */
const cutCycles = (nodes: Map<string, WorkNode>): Map<string, WorkNode> => {
  for (const node of nodes.values()) {
    if (node.parent !== null && !nodes.has(node.parent))
      nodes.set(node.id, { ...node, parent: null })
  }
  const done = new Set<string>()
  for (const start of nodes.keys()) {
    const path: Array<string> = []
    const onPath = new Set<string>()
    let at: string | null = start
    while (at !== null && !done.has(at)) {
      if (onPath.has(at)) {
        const loop = path.slice(path.indexOf(at))
        const oldest = loop.reduce((a, b) =>
          (nodes.get(a)?.startedAt ?? 0) <= (nodes.get(b)?.startedAt ?? 0) ? a : b,
        )
        const cut = nodes.get(oldest)
        if (cut !== undefined) nodes.set(oldest, { ...cut, parent: null })
        break
      }
      path.push(at)
      onPath.add(at)
      at = nodes.get(at)?.parent ?? null
    }
    for (const id of path) done.add(id)
  }
  return nodes
}

/** `ids` and every ancestor of them. */
const withAncestors = (
  nodes: ReadonlyMap<string, WorkNode>,
  ids: Iterable<string>,
): ReadonlySet<string> => {
  const found = new Set<string>()
  for (const id of ids) {
    let at: string | null = id
    while (at !== null && !found.has(at)) {
      found.add(at)
      at = nodes.get(at)?.parent ?? null
    }
  }
  return found
}

/** Whether `node` lives, or ended less than `within` ms before `now`. */
const recent = (node: WorkNode, now: number, within: number) =>
  isWorkAlive(node.state) || (node.endedAt !== null && now - node.endedAt < within)

/**
 * What a stream of `root` shows of `tree` at `now`, 500 nodes at most (what lives first, then the
 * most recent); a node whose parent was left out becomes a root. Pure.
 */
export const underRoot = (
  tree: WorkTree,
  root: WorkRoot,
  now: number,
): ReadonlyMap<string, WorkNode> => {
  const { nodes } = tree
  let ids: ReadonlySet<string>
  switch (root._tag) {
    case "Session":
      ids = workUnder(nodes, sessionWorkId(root.id))
      break
    case "Run":
      ids = workUnder(nodes, tree.folded.get(root.id) ?? runWorkId(root.id))
      break
    case "Workspace":
      ids = withAncestors(
        nodes,
        [...nodes.values()]
          .filter(
            (node) =>
              tree.workspaces.get(node.id) === root.id && recent(node, now, WORKSPACE_RECENT_MS),
          )
          .map((node) => node.id),
      )
      break
    case "Live": {
      const within = root.recentMs ?? LIVE_RECENT_MS
      ids = withAncestors(
        nodes,
        [...nodes.values()].filter((node) => recent(node, now, within)).map((node) => node.id),
      )
      break
    }
  }
  return capped(
    [...ids].flatMap((id) => {
      const node = nodes.get(id)
      return node === undefined ? [] : [node]
    }),
  )
}

/** At most `WORK_NODES_AT_MOST` nodes: what lives first, then the most recent. */
const capped = (shown: ReadonlyArray<WorkNode>): ReadonlyMap<string, WorkNode> => {
  const kept =
    shown.length <= WORK_NODES_AT_MOST
      ? shown
      : [...shown]
          .sort((a, b) => {
            const alive = Number(isWorkAlive(b.state)) - Number(isWorkAlive(a.state))
            if (alive !== 0) return alive
            return (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt)
          })
          .slice(0, WORK_NODES_AT_MOST)
  const ids = new Set(kept.map((node) => node.id))
  return new Map(
    kept.map((node) => [
      node.id,
      node.parent !== null && !ids.has(node.parent) ? { ...node, parent: null } : node,
    ]),
  )
}
