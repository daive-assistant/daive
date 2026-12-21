import type {
  SessionHoldup,
  SessionTask,
  SessionTaskKind,
  SessionTaskOutput,
  Text,
} from "@daive/sdk/contracts"
import { connectionLostAtom, DaiveClient, reconnecting, sessionAtom } from "@daive/sdk/web"
import { Effect, Option, Schedule, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { sessionRunsAtom } from "../../runs/index.ts"
import { sameValue } from "../model/conversationModel.ts"
import {
  DEFAULT_DENSITIES,
  DENSITY_KEY,
  type Densities,
  type Density,
  type DensityPlace,
  readDensities,
  writeDensities,
} from "../model/densityModel.ts"
import { HOLDUP_AFTER_MS, isLive, nowOf, nowTitleOf } from "../model/nowModel.ts"
import { emptyThread, type HeldThread, threadAfter } from "../model/taskThread.ts"
import {
  emptyLaneBook,
  type LaneBook,
  runLinesOf,
  type Thread,
  type ThreadRun,
  type Tick,
  threadRunsOf,
  threadsOf,
  ticksOf,
} from "../model/threads.ts"
import {
  conversationAtom,
  draftAtom,
  type HeldTasks,
  sessionSubagentsAtom,
  sessionTasksAtom,
} from "./sessions.ts"

/**
 * The work of a session as the page draws it: its tasks as the conversation and the line « Now »
 * read them, each atom changing only when what it gives does, so that a task's progress draws
 * again the line and its rows, nothing else.
 */

/** `<session>\u0000<task>`, as `sessionPathsKey`: one task (or one call) of a session. */
export const taskKey = (session: string, task: string): string => `${session}\u0000${task}`

const splitKey = (key: string): readonly [string, string] => {
  const cut = key.indexOf("\u0000")
  return [key.slice(0, cut), key.slice(cut + 1)]
}

const NO_TASKS: ReadonlyMap<string, SessionTask> = new Map()

/** The tasks of the session `id` as far as they are read; none while they cannot be. */
const heldTasksOf = (held: AsyncResult.AsyncResult<HeldTasks, unknown>) =>
  AsyncResult.isSuccess(held) ? held.value : null

/** `next`, or what `self` held when it holds the same, field by field. */
const kept = <A>(self: Option.Option<A>, next: A): A =>
  Option.isSome(self) && sameValue(self.value, next) ? self.value : next

const NO_LIVE: ReadonlyArray<SessionTask> = []

/** The tasks of the session `id` that still go on, in the order of their birth. */
export const liveTasksAtom = Atom.family((id: string) =>
  Atom.make((get): ReadonlyArray<SessionTask> => {
    const tasks = heldTasksOf(get(sessionTasksAtom(id)))?.tasks ?? NO_TASKS
    const live = [...tasks.values()].filter(isLive)
    return live.length === 0
      ? NO_LIVE
      : kept(
          get.self<ReadonlyArray<SessionTask>>(),
          live.toSorted((a, b) => a.startedAt - b.startedAt),
        )
  }),
)

const NO_CALLS: ReadonlySet<string> = new Set()

const NO_LABELS: Readonly<Record<string, Text>> = {}

/**
 * The labels of my agents the session `id` is offered as subagents, by their key (what a task of
 * `kind: "agent"` has as its `detail`): the name of their thread. Read once a task of an agent
 * exists, and left empty when the list cannot be read. The same object while it holds the same.
 */
export const agentLabelsAtom = Atom.family((id: string) =>
  Atom.make((get): Readonly<Record<string, Text>> => {
    const tasks = heldTasksOf(get(sessionTasksAtom(id)))?.tasks ?? NO_TASKS
    if (![...tasks.values()].some((task) => task.kind === "agent" && task.detail !== null)) {
      return NO_LABELS
    }
    const offered = get(sessionSubagentsAtom(id))
    if (!AsyncResult.isSuccess(offered) || offered.value.length === 0) return NO_LABELS
    return kept(
      get.self<Readonly<Record<string, Text>>>(),
      Object.fromEntries(offered.value.map((one) => [one.key, one.label])),
    )
  }),
)

/**
 * What names `task`: the label of my agent when it is one the session was offered, found by its
 * key, otherwise the label Claude gave it.
 */
export const taskNameOf = (
  task: Pick<SessionTask, "kind" | "detail" | "label">,
  labels: Readonly<Record<string, Text>>,
): Text => {
  const mine =
    task.kind === "agent" && task.detail !== null && Object.hasOwn(labels, task.detail)
      ? labels[task.detail]
      : undefined
  return mine ?? { literal: task.label }
}

/**
 * The calls of the session `id` that started a task it knows: they stand alone in every density,
 * and draw the task's line. The same set while none comes or goes.
 */
export const taskCallsAtom = Atom.family((id: string) =>
  Atom.make((get): ReadonlySet<string> => {
    const tasks = heldTasksOf(get(sessionTasksAtom(id)))?.tasks ?? NO_TASKS
    const calls = new Set<string>()
    for (const task of tasks.values()) {
      if (task.parent === null && task.toolUse !== null) calls.add(task.toolUse)
    }
    if (calls.size === 0) return NO_CALLS
    const before = get.self<ReadonlySet<string>>()
    return Option.isSome(before) &&
      before.value.size === calls.size &&
      [...calls].every((call) => before.value.has(call))
      ? before.value
      : calls
  }),
)

/** What the line of the call that started a task tells of it: never its progress. */
export interface TaskLook {
  readonly id: string
  readonly kind: SessionTaskKind
  readonly label: string
  /** The command, the agent's type. */
  readonly detail: string | null
  readonly state: SessionTask["state"]
  readonly background: boolean
  /** How long it took, once it ended; `null` while it goes on or when it is not known. */
  readonly durationMs: number | null
  /** How many tasks it started still go on (`2 inside`). */
  readonly inside: number
}

/** The task started by the call of `key` (`taskKey(session, toolUse)`), as its line tells it. */
export const taskOfCallAtom = Atom.family((key: string) => {
  const [id, toolUse] = splitKey(key)
  return Atom.make((get): TaskLook | null => {
    const tasks = heldTasksOf(get(sessionTasksAtom(id)))?.tasks ?? NO_TASKS
    let found: SessionTask | null = null
    for (const task of tasks.values()) {
      if (task.toolUse === toolUse && task.parent === null) found = task
    }
    if (found === null) return null
    const task = found
    let inside = 0
    for (const other of tasks.values()) if (other.parent === task.id && isLive(other)) inside++
    return kept(get.self<TaskLook | null>(), {
      id: task.id,
      kind: task.kind,
      label: task.label,
      detail: task.detail,
      state: task.state,
      background: task.background,
      durationMs: isLive(task)
        ? null
        : (task.usage?.durationMs ??
          (task.endedAt === null ? null : task.endedAt - task.startedAt)),
      inside,
    })
  })
})

/**
 * What Claude waits on in the session `id`, once it waited `HOLDUP_AFTER_MS`: a call that answers
 * at once never shows. The same object while it stays.
 */
export const holdupAtom = Atom.family((id: string) =>
  Atom.make((get): SessionHoldup | null => {
    const holdup = heldTasksOf(get(sessionTasksAtom(id)))?.holdup ?? null
    if (holdup === null) return null
    const left = holdup.since + HOLDUP_AFTER_MS - Date.now()
    if (left > 0) {
      const timer = setTimeout(() => get.refreshSelf(), left)
      get.addFinalizer(() => clearTimeout(timer))
      return null
    }
    return kept(get.self<SessionHoldup | null>(), holdup)
  }),
)

/** Only what the line needs of the draft: `text`, `thinking` or `null`, so it redraws on a change of kind. */
export const writingKindAtom = Atom.family((id: string) =>
  Atom.make((get): "text" | "thinking" | null => {
    const draft = get(draftAtom(id))
    return AsyncResult.isSuccess(draft) && draft.value !== null ? draft.value.block : null
  }),
)

/**
 * The word the tab's title of the session `id` starts with (`nowTitleOf`): `Needs me`, `Working`,
 * `Ready`, `Failed`, `Stopped`. It changes only when the word does, never with a task's progress.
 * The word needs the session and its tasks alone: what Claude writes or waits on and the
 * conversation change the line's words, never the title's, and the header that reads it stays on
 * the Changes tab, where no draft is listened to.
 */
export const nowTitleAtom = Atom.family((id: string) =>
  Atom.make((get): Text | null => {
    const session = get(sessionAtom(id))
    if (session == null) return null
    const word = nowTitleOf(
      nowOf({
        session,
        items: [],
        tasks: get(liveTasksAtom(id)),
        holdup: null,
        writing: null,
        lostSince: null,
        refused: null,
        requestOutOfView: false,
        receipt: null,
      }),
    )
    return kept(get.self<Text | null>(), word)
  }),
)

/**
 * What the page keeps of the threads of the session `id` while the tab lives (keepAlive): the
 * lanes given, the ends seen. Fed by `threadsAtom`, never emptied: going to another session and
 * back, or a reconnection, keeps every thread in its lane.
 */
export const laneBookAtom = Atom.family((_id: string) =>
  Atom.make<LaneBook>(emptyLaneBook).pipe(Atom.keepAlive),
)

const NO_THREADS: ReadonlyArray<Thread> = []
const NO_THREAD_RUNS: ReadonlyArray<ThreadRun> = []
const NO_RUN_LINES: ReadonlyMap<string, number> = new Map()

/**
 * The runs Claude launched from the session `id` by a call of its own, as their threads need
 * them (`threadRunsOf` over `sessionRunsAtom`, each with its end line in the conversation,
 * `runLinesOf`): the same array while none starts, ends or goes,
 * so that a run's progress draws no gutter again.
 */
export const threadRunsAtom = Atom.family((id: string) =>
  Atom.make((get): ReadonlyArray<ThreadRun> => {
    const result = get(sessionRunsAtom(id))
    const self = get.self<ReadonlyArray<ThreadRun>>()
    // A list that cannot be read for a while (a reconnection) leaves the threads where they were.
    if (!AsyncResult.isSuccess(result)) return Option.isSome(self) ? self.value : NO_THREAD_RUNS
    const conversation = get(conversationAtom(id))
    const lines = AsyncResult.isSuccess(conversation)
      ? runLinesOf(conversation.value.items)
      : NO_RUN_LINES
    const runs = threadRunsOf(result.value, id, lines)
    return runs.length === 0 ? NO_THREAD_RUNS : kept(self, runs)
  }),
)

/**
 * The threads of the session `id` (`threadsOf` over its conversation, its tasks, the runs Claude
 * launched from it and its book),
 * the same array while none moves: a task's progress draws no gutter again.
 */
export const threadsAtom = Atom.family((id: string) =>
  Atom.make((get): ReadonlyArray<Thread> => {
    const conversation = get(conversationAtom(id))
    const items = AsyncResult.isSuccess(conversation) ? conversation.value.items : []
    const tasks = heldTasksOf(get(sessionTasksAtom(id)))?.tasks ?? NO_TASKS
    const book = get.once(laneBookAtom(id))
    const { threads, book: next } = threadsOf(
      items,
      [...tasks.values()],
      items.at(-1)?.seq ?? 0,
      book,
      get(threadRunsAtom(id)),
    )
    if (next !== book) get.set(laneBookAtom(id), next)
    return threads.length === 0 ? NO_THREADS : kept(get.self<ReadonlyArray<Thread>>(), threads)
  }),
)

/** The `seq` of the last item of the conversation of the session `id`; 0 before any. */
const lastSeqAtom = Atom.family((id: string) =>
  Atom.make((get): number => {
    const conversation = get(conversationAtom(id))
    return AsyncResult.isSuccess(conversation) ? (conversation.value.items.at(-1)?.seq ?? 0) : 0
  }),
)

/** The ticks seen live, 2 000 at most, the oldest out. */
const TICKS_KEPT = 2_000

/** What the ticks of a session keep: the tools each task had, the ticks, and since when it reads. */
interface TickState {
  readonly counts: ReadonlyMap<string, number>
  readonly ticks: ReadonlyArray<Tick>
  /** When the tab began to read the session, epoch ms; a task that started before is no tick's. */
  readonly since: number
}

/**
 * Kept while the tab lives (keepAlive): what the ticks of the session `id` need to grow. A task
 * that started before the tab read the session (it opens on a session at work, or a reconnection
 * brings it) is counted as it is, with no tick; one that starts after counts from its first call.
 */
const tickStateAtom = Atom.family((id: string) =>
  Atom.make((get): TickState => {
    const held = get(sessionTasksAtom(id))
    const row = Math.floor(get(lastSeqAtom(id))) + 1
    const self = get.self<TickState>()
    const before: TickState = Option.isSome(self)
      ? self.value
      : { counts: new Map(), ticks: [], since: Date.now() }
    if (!AsyncResult.isSuccess(held)) return before
    const tasks = [...held.value.tasks.values()]
    const counts = new Map(before.counts)
    for (const task of tasks) {
      if (!counts.has(task.id)) {
        counts.set(task.id, task.startedAt >= before.since ? 0 : (task.usage?.tools ?? 0))
      }
    }
    const fresh = ticksOf(counts, tasks, row)
    const next = new Map<string, number>()
    for (const task of tasks) next.set(task.id, task.usage?.tools ?? counts.get(task.id) ?? 0)
    const same =
      next.size === before.counts.size &&
      [...next].every(([task, tools]) => before.counts.get(task) === tools)
    if (fresh.length === 0 && same) return before
    return {
      counts: next,
      ticks: fresh.length === 0 ? before.ticks : [...before.ticks, ...fresh].slice(-TICKS_KEPT),
      since: before.since,
    }
  }).pipe(Atom.keepAlive),
)

const NO_TICKS: ReadonlyArray<Tick> = []

/**
 * The calls of the subagents the tab saw live, each at the row being written then (2 000 at most,
 * the oldest out), fed when `usage.tools` of a task grows: the dots of the margin, and where
 * `Here when Claude wrote this` goes. The same array while none comes.
 */
export const ticksAtom = Atom.family((id: string) =>
  Atom.make((get): ReadonlyArray<Tick> => {
    const { ticks } = get(tickStateAtom(id))
    return ticks.length === 0 ? NO_TICKS : ticks
  }),
)

/** What the margin of a row draws from. */
export interface Margin {
  readonly threads: ReadonlyArray<Thread>
  readonly ticks: ReadonlyArray<Tick>
}

/** The threads and the ticks together, changing when the one or the other does. */
export const marginAtom = Atom.family((id: string) =>
  Atom.make((get): Margin => ({ threads: get(threadsAtom(id)), ticks: get(ticksAtom(id)) })),
)

/** Since when the server is out of reach, epoch ms; `null` while it is reached. */
export const lostSinceAtom = Atom.make((get): number | null => {
  if (!get(connectionLostAtom)) return null
  const before = get.self<number | null>()
  return Option.isSome(before) && before.value !== null ? before.value : Date.now()
}).pipe(Atom.keepAlive)

/** Where the choice of showing the rows under the line is kept, for every session. */
const ROWS_KEY = "daive.session.nowRows"

const readRowsShown = (): boolean => {
  try {
    return globalThis.localStorage?.getItem(ROWS_KEY) !== "hidden"
  } catch {
    return true
  }
}

/** Whether the rows of the tasks under way show under the line: my choice, kept. */
export const nowRowsShownAtom = Atom.writable(
  () => readRowsShown(),
  (ctx, shown: boolean) => {
    try {
      globalThis.localStorage?.setItem(ROWS_KEY, shown ? "shown" : "hidden")
    } catch {
      // Kept for this visit only.
    }
    ctx.setSelf(shown)
  },
).pipe(Atom.keepAlive)

const readKeptDensities = (): Densities => {
  try {
    return readDensities(globalThis.localStorage?.getItem(DENSITY_KEY) ?? null)
  } catch {
    return DEFAULT_DENSITIES
  }
}

/** The densities chosen, for every session: the page's and the small surfaces' (`DENSITY_KEY`). */
const densitiesAtom = Atom.writable(
  () => readKeptDensities(),
  (ctx, densities: Densities) => {
    try {
      globalThis.localStorage?.setItem(DENSITY_KEY, writeDensities(densities))
    } catch {
      // Kept for this visit only.
    }
    ctx.setSelf(densities)
  },
).pipe(Atom.keepAlive)

/** How much a conversation draws on `place`: my choice, kept; `normal` on the page, `summary` elsewhere. */
export const densityAtom = Atom.family((place: DensityPlace) =>
  Atom.writable(
    (get): Density => get(densitiesAtom)[place],
    (ctx, density: Density) =>
      ctx.set(densitiesAtom, { ...ctx.get(densitiesAtom), [place]: density }),
  ),
)

/** One task of a session as its side reads it: `reading` until the tasks came, `null` once gone. */
export type TaskRead = SessionTask | null | "reading"

/**
 * The task of `key` (`taskKey`), whole: what its side shows; `reading` while the tasks of its
 * session were never read, `null` when they hold it no more (a restart of Daive keeps none).
 */
export const taskAtom = Atom.family((key: string) => {
  const [id, task] = splitKey(key)
  return Atom.make((get): TaskRead => {
    const held = get(sessionTasksAtom(id))
    if (!AsyncResult.isSuccess(held)) return "reading"
    const found = held.value.tasks.get(task)
    if (found === undefined) return held.waiting && held.value.tasks.size === 0 ? "reading" : null
    return found
  })
})

const NO_CHILDREN: ReadonlyArray<SessionTask> = []

/** The tasks the task of `key` (`taskKey`) started, in the order of their birth. */
export const taskChildrenAtom = Atom.family((key: string) => {
  const [id, task] = splitKey(key)
  return Atom.make((get): ReadonlyArray<SessionTask> => {
    const tasks = heldTasksOf(get(sessionTasksAtom(id)))?.tasks ?? NO_TASKS
    const children = [...tasks.values()].filter((one) => one.parent === task)
    return children.length === 0
      ? NO_CHILDREN
      : kept(
          get.self<ReadonlyArray<SessionTask>>(),
          children.toSorted((a, b) => a.startedAt - b.startedAt),
        )
  })
})

/** Whether the task of `key` (`taskKey`) still goes on: what its output's reads follow. */
const taskLiveAtom = Atom.family((key: string) =>
  Atom.make((get) => {
    const task = get(taskAtom(key))
    return task !== null && task !== "reading" && isLive(task)
  }),
)

/**
 * What the subagent of `key` (`taskKey`) did (`WatchSessionTask`), each change folded by
 * `threadAfter`, subscribed again once the connection is back. Initial until the server's first.
 */
export const taskThreadAtom = Atom.family((key: string) => {
  const [id, task] = splitKey(key)
  return DaiveClient.runtime.atom(
    reconnecting(
      Stream.unwrap(
        Effect.gen(function* () {
          const client = yield* DaiveClient
          return client("WatchSessionTask", { id, task })
        }),
      ),
    ).pipe(
      Stream.scan((): HeldThread => emptyThread, threadAfter),
      // The seed is not what the server said: the thread is read once its first change came.
      Stream.drop(1),
    ),
  )
})

/** How often the output of a command that goes on is read again: Claude Code pushes nothing. */
const OUTPUT_EVERY = "1 second"

/**
 * What the command of `key` (`taskKey`) printed (`ReadSessionTaskOutput`): read each second, one
 * read at a time, only while something shows it (its side), and once more when the task ends.
 */
export const taskOutputAtom = Atom.family((key: string) => {
  const [id, task] = splitKey(key)
  return DaiveClient.runtime.atom((get) => {
    const read = Effect.gen(function* () {
      const client = yield* DaiveClient
      return yield* client("ReadSessionTaskOutput", { id, task })
    })
    return reconnecting(
      get(taskLiveAtom(key))
        ? Stream.fromEffectSchedule(read, Schedule.spaced(OUTPUT_EVERY))
        : Stream.fromEffect(read),
    ) satisfies Stream.Stream<SessionTaskOutput, unknown, unknown>
  })
})

/** Stops a node of the tree of work: a task, a session's turn, my command (`StopWork`). */
export const stopWorkAtom = DaiveClient.mutation("StopWork")
