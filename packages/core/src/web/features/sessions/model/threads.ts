import {
  isEnded,
  type RunSummary,
  runReportOf,
  type SessionTask,
  type SessionTaskKind,
} from "@daive/sdk/contracts"
import type { Item } from "./conversationModel.ts"
import { isLive } from "./nowModel.ts"

/**
 * The threads of a conversation: each task of the background started by its main conversation runs
 * beside the text, in the margin, from the call that started it to its end line, as a branch in a
 * git graph. Positions are `seq`s, never times nor pixels: each row of the conversation draws its
 * own piece of the lanes (`gutterOf`). Pure.
 */

/** What starts the id of the thread of a run launched from the session: `run:<id>`. */
const RUN_THREAD = "run:"

/** The id of the thread of the run `run`, and of the side that shows it. */
export const runThreadId = (run: string): string => `${RUN_THREAD}${run}`

/** The run a thread is of, `null` for the thread of a task. */
export const runOfThread = (thread: string): string | null =>
  thread.startsWith(RUN_THREAD) && thread.length > RUN_THREAD.length
    ? thread.slice(RUN_THREAD.length)
    : null

/** 1 and 2 hold one thread at a time; 3 holds the rest, drawn as a bundle where it holds more. */
export type Lane = 1 | 2 | 3

export interface Thread {
  /** The task's id; `run:<id>` for a run launched from the session (`runThreadId`). */
  readonly id: string
  readonly lane: Lane
  readonly kind: SessionTaskKind | "run"
  /** The `seq` of the call that started it. */
  readonly from: number
  /** The `seq` of its end line, or of the last row when Daive saw it end without one; `null` while it lives. */
  readonly to: number | null
  /** It ends on its end line, back to Claude; `false` while it lives, or where it ended unseen. */
  readonly back: boolean
}

/** What the page keeps of its threads while the tab lives: a lane once given is never given again. */
export interface LaneBook {
  readonly lanes: ReadonlyMap<string, Lane>
  /** Threads seen ending with no end line: the last `seq` at that moment. */
  readonly endSeen: ReadonlyMap<string, number>
}

export const emptyLaneBook: LaneBook = { lanes: new Map(), endSeen: new Map() }

/** No parent, its call in the conversation (`calls`: the ids of `ToolUse` items), in the background now or once. */
export const startsThread = (
  task: SessionTask,
  calls: ReadonlySet<string> | ReadonlyMap<string, number>,
  book: LaneBook,
): boolean =>
  task.parent === null &&
  task.toolUse !== null &&
  calls.has(task.toolUse) &&
  (task.background || book.lanes.has(task.id))

/** A run launched from the session by a call of Claude's: what its thread needs of it. */
export interface ThreadRun {
  /** The thread's id (`runThreadId`). */
  readonly id: string
  /** The call that launched it, which the thread leaves. */
  readonly toolUse: string
  /** It has not ended: its thread goes on. */
  readonly live: boolean
  /**
   * The `seq` of its end line (the report of its end, spec 06 step 4), when the conversation has
   * it: the thread goes back to Claude there. Absent until that line exists.
   */
  readonly line?: number | null
}

/**
 * The end line of each run the conversation reports, by the run's id: the `seq` of the first
 * message of Daive's whose `runs` letter names it (`runReportOf`). Pure.
 */
export const runLinesOf = (items: ReadonlyArray<Item>): ReadonlyMap<string, number> => {
  const lines = new Map<string, number>()
  for (const item of items) {
    if (item.kind !== "user" || item.letters === undefined) continue
    for (const letter of item.letters) {
      if (letter.from !== "runs") continue
      for (const run of runReportOf(letter.text)?.report.runs ?? []) {
        if (!lines.has(run.id)) lines.set(run.id, item.seq)
      }
    }
  }
  return lines
}

/**
 * The runs of `runs` that start a thread of the session `session`: those Claude launched by a
 * call of its own (`core_launch`, whose card I answered), with no parent. A run I launched by hand
 * has no call to leave from. Each takes its end line from `lines` (`runLinesOf`), when the
 * conversation has it. Pure.
 */
export const threadRunsOf = (
  runs: ReadonlyArray<RunSummary>,
  session: string,
  lines: ReadonlyMap<string, number> = new Map(),
): ReadonlyArray<ThreadRun> =>
  runs.flatMap((run): ReadonlyArray<ThreadRun> => {
    if (
      run.launchedBy._tag !== "Session" ||
      run.launchedBy.session !== session ||
      run.launchedBy.toolUse === null ||
      run.parent !== null
    ) {
      return []
    }
    const line = lines.get(run.id)
    const thread = {
      id: runThreadId(run.id),
      toolUse: run.launchedBy.toolUse,
      live: !isEnded(run.status),
    }
    return [line === undefined ? thread : { ...thread, line }]
  })

/** A thread before its lane: what the conversation and the tasks tell of it. */
interface Candidate {
  readonly id: string
  readonly kind: SessionTaskKind | "run"
  readonly from: number
  /** The `seq` of its end line, when the conversation has it. */
  readonly line: number | null
  /** Its task still goes on. */
  readonly live: boolean
}

/** Whether two spans of `seq`s meet; `null` is a span that goes on. */
const overlaps = (a: Pick<Thread, "from" | "to">, b: Pick<Thread, "from" | "to">) =>
  a.from <= (b.to ?? Number.POSITIVE_INFINITY) && b.from <= (a.to ?? Number.POSITIVE_INFINITY)

const byFrom = (a: Pick<Thread, "from" | "id">, b: Pick<Thread, "from" | "id">) =>
  a.from - b.from || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * The threads of the conversation: those of its end lines (`taskEnd` items whose call is in it),
 * those of `tasks` that start one, and those of the `runs` Claude launched by a call in it (they
 * end on their line when `runs` gives it, else where Daive saw them end, and one first seen already
 * ended, with no line, ends at its call). A thread in `book` keeps its lane. A new one, taken in the
 * order of `from`, gets the smallest of 1 and 2 free over its whole span, else 3. Gives the book
 * back, grown; never changes what it held (`book` itself when it does not grow).
 *
 * A thread ends at its end line. One whose task ended with no end line yet ends at the last `seq`
 * of that moment, kept in the book; its line, come later, takes it to its end, unless another
 * thread took its lane in between (lanes 1 and 2 never hold two threads at once).
 */
export const threadsOf = (
  items: ReadonlyArray<Item>,
  tasks: ReadonlyArray<SessionTask>,
  lastSeq: number,
  book: LaneBook,
  runs: ReadonlyArray<ThreadRun> = [],
): { readonly threads: ReadonlyArray<Thread>; readonly book: LaneBook } => {
  const calls = new Map<string, number>()
  const lines = new Map<
    string,
    { readonly seq: number; readonly toolUse: string; readonly kind: SessionTaskKind }
  >()
  for (const item of items) {
    if (item.kind === "tool") calls.set(item.use.id, item.seq)
    else if (
      item.kind === "taskEnd" &&
      item.event.toolUse !== null &&
      !lines.has(item.event.task)
    ) {
      lines.set(item.event.task, {
        seq: item.seq,
        toolUse: item.event.toolUse,
        kind: item.event.kind,
      })
    }
  }
  const candidates = new Map<string, Candidate>()
  for (const [id, line] of lines) {
    const from = calls.get(line.toolUse)
    if (from !== undefined)
      candidates.set(id, { id, kind: line.kind, from, line: line.seq, live: false })
  }
  for (const task of tasks) {
    if (!startsThread(task, calls, book) || task.toolUse === null) continue
    const known = candidates.get(task.id)
    const from = calls.get(task.toolUse) ?? 0
    candidates.set(
      task.id,
      known === undefined
        ? { id: task.id, kind: task.kind, from, line: null, live: isLive(task) }
        : { ...known, live: isLive(task) },
    )
  }

  const endSeen = new Map(book.endSeen)
  for (const run of runs) {
    const from = calls.get(run.toolUse)
    if (from === undefined) continue
    const line = run.line ?? null
    // Ended before the tab saw it (a reload, a run of another day): it ran beside nothing the tab
    // knows, so its thread stops at its call rather than spanning the rows written since.
    if (!run.live && line === null && !book.lanes.has(run.id) && !endSeen.has(run.id)) {
      endSeen.set(run.id, from)
    }
    candidates.set(run.id, { id: run.id, kind: "run", from, line, live: run.live })
  }

  /** Where a thread ends without the lane's next holder in mind: its line, its end seen, or on. */
  const endOf = (candidate: Candidate): Pick<Thread, "to" | "back"> => {
    if (candidate.line !== null) return { to: candidate.line, back: true }
    const seen = endSeen.get(candidate.id)
    if (seen !== undefined) return { to: seen, back: false }
    if (candidate.live) return { to: null, back: false }
    const at = Math.max(lastSeq, candidate.from)
    endSeen.set(candidate.id, at)
    return { to: at, back: false }
  }

  const all = [...candidates.values()].sort(byFrom)
  const held = all.filter((candidate) => book.lanes.has(candidate.id))
  const placed: Array<Thread> = held.map((candidate) => ({
    id: candidate.id,
    kind: candidate.kind,
    from: candidate.from,
    lane: book.lanes.get(candidate.id) ?? 3,
    ...endOf(candidate),
  }))
  // A line come after its end was seen: the thread reaches it, unless its lane went on meanwhile.
  for (const [index, thread] of placed.entries()) {
    const seen = book.endSeen.get(thread.id)
    if (!thread.back || seen === undefined || thread.lane === 3 || thread.to === null) continue
    const to = thread.to
    const taken = placed.some(
      (other) =>
        other.id !== thread.id &&
        other.lane === thread.lane &&
        other.from > seen &&
        other.from <= to,
    )
    if (taken) placed[index] = { ...thread, to: seen, back: false }
  }

  // A thread that went and came back (the runs read again) may find its lane taken by one given
  // after it: that one keeps it, and the one back is drawn in the third until its end.
  const given = [...book.lanes.keys()]
  for (const [index, thread] of placed.entries()) {
    if (thread.lane === 3) continue
    const displaced = placed.some(
      (other) =>
        other.id !== thread.id &&
        other.lane === thread.lane &&
        overlaps(other, thread) &&
        given.indexOf(other.id) > given.indexOf(thread.id),
    )
    if (displaced) placed[index] = { ...thread, lane: 3 }
  }

  const lanes = new Map(book.lanes)
  for (const candidate of all) {
    if (book.lanes.has(candidate.id)) continue
    const span = { from: candidate.from, ...endOf(candidate) }
    const lane: Lane =
      ([1, 2] as const).find((free) =>
        placed.every((other) => other.lane !== free || !overlaps(other, span)),
      ) ?? 3
    lanes.set(candidate.id, lane)
    placed.push({ id: candidate.id, kind: candidate.kind, lane, ...span })
  }

  const grew = lanes.size !== book.lanes.size || endSeen.size !== book.endSeen.size
  return {
    threads: placed.sort(byFrom),
    book: grew ? { lanes, endSeen } : book,
  }
}

/** A call of a subagent, seen live, at the row being written then. */
export interface Tick {
  readonly task: string
  readonly row: number
  readonly tools: number
  readonly tool: string | null
}

/** At most this many ticks are drawn per thread and row. */
const TICKS_SHOWN = 3

/**
 * The ticks of what `tasks` called since `before` (the count of tools each had, by task), at
 * `row`: one per call, the name of the tool on the last of a batch alone (a progress names only
 * the last tool it saw). A task `before` does not hold gave none: what the tab did not see live
 * is no tick. A jump of many calls keeps its last few: no row draws more than three. Pure.
 */
export const ticksOf = (
  before: ReadonlyMap<string, number>,
  tasks: ReadonlyArray<SessionTask>,
  row: number,
): ReadonlyArray<Tick> => {
  const ticks: Array<Tick> = []
  for (const task of tasks) {
    const was = before.get(task.id)
    const now = task.usage?.tools
    if (was === undefined || now === undefined || now <= was) continue
    for (let tools = Math.max(was + 1, now - TICKS_SHOWN + 1); tools <= now; tools++) {
      ticks.push({ task: task.id, row, tools, tool: tools === now ? task.lastTool : null })
    }
  }
  return ticks
}

/**
 * The last call of the subagent `task` the tab saw at the row `row` or before (`null`: the row
 * being written, or any): where a click on its thread beside that row opens it. `null` when it saw none.
 */
export const tickAt = (
  ticks: ReadonlyArray<Tick>,
  task: string,
  row: number | null,
): Tick | null => {
  const high = row ?? Number.POSITIVE_INFINITY
  let found: Tick | null = null
  for (const tick of ticks) {
    if (tick.task === task && tick.row <= high && (found === null || tick.tools > found.tools)) {
      found = tick
    }
  }
  return found
}

/**
 * Where `Here when Claude wrote this` goes in a subagent's thread: the index in `thread` of its
 * `tick.tools`-th call, when nothing earlier is cut (`earlier` is 0) and that call is the tool
 * `tick.tool` names. `null` otherwise: a count that does not fit says nothing.
 */
export const hereOf = (thread: ReadonlyArray<Item>, earlier: number, tick: Tick): number | null => {
  if (earlier !== 0 || tick.tool === null || tick.tools < 1) return null
  let calls = 0
  for (const [index, item] of thread.entries()) {
    if (item.kind !== "tool") continue
    calls++
    if (calls === tick.tools) return item.use.tool === tick.tool ? index : null
  }
  return null
}

/** A thread's id in a gutter's code: nothing in it reads as a separator. */
const encodeId = (id: string) =>
  encodeURIComponent(id).replace(
    /[.!~*'()]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  )

/** Where a thread stands beside one row. */
const relationOf = (thread: Thread, first: number, last: number) => {
  const starts = thread.from >= first && thread.from <= last
  const ends = thread.to !== null && thread.to >= first && thread.to <= last
  return { starts, ends }
}

/**
 * What the gutter draws beside a row holding `first` to `last`, as a string: two equal strings
 * draw the same, so `Gutter` is a `memo` on it. `last` is `null` for the row being written.
 * `1=a` passes, `2<b` starts, `3>c` comes back, `1|d` stops where its end was seen, `3=*4` a
 * bundle of four, `1=a.2` two ticks; `~` marks a thread that lives.
 */
export const gutterOf = (
  threads: ReadonlyArray<Thread>,
  ticks: ReadonlyArray<Tick>,
  first: number,
  last: number | null,
): string => {
  const high = last ?? Number.POSITIVE_INFINITY
  const shown = threads.filter(
    (thread) => thread.from <= high && (thread.to ?? Number.POSITIVE_INFINITY) >= first,
  )
  if (shown.length === 0) return ""
  const ticksOf = (ids: ReadonlySet<string>) =>
    Math.min(
      TICKS_SHOWN,
      ticks.filter((tick) => ids.has(tick.task) && tick.row >= first && tick.row <= high).length,
    )
  const tail = (live: boolean, count: number) => `${live ? "~" : ""}${count > 0 ? `.${count}` : ""}`
  const codes: Array<string> = []
  for (const lane of [1, 2] as const) {
    for (const thread of shown.filter((one) => one.lane === lane)) {
      const { starts, ends } = relationOf(thread, first, high)
      const relation = `${starts ? "<" : ""}${ends ? (thread.back ? ">" : "|") : ""}` || "="
      codes.push(
        `${lane}${relation}${encodeId(thread.id)}${tail(thread.to === null, ticksOf(new Set([thread.id])))}`,
      )
    }
  }
  const bundle = shown.filter((one) => one.lane === 3)
  const [alone] = bundle
  if (bundle.length === 1 && alone !== undefined) {
    const { starts, ends } = relationOf(alone, first, high)
    const relation = `${starts ? "<" : ""}${ends ? (alone.back ? ">" : "|") : ""}` || "="
    codes.push(
      `3${relation}${encodeId(alone.id)}${tail(alone.to === null, ticksOf(new Set([alone.id])))}`,
    )
  } else if (bundle.length > 1) {
    const relations = bundle.map((thread) => ({ thread, ...relationOf(thread, first, high) }))
    const relation =
      `${relations.some((one) => one.starts) ? "<" : ""}${relations.some((one) => one.ends && one.thread.back) ? ">" : ""}${relations.some((one) => one.ends && !one.thread.back) ? "|" : ""}` ||
      "="
    codes.push(
      `3${relation}*${bundle.length}${tail(
        bundle.some((thread) => thread.to === null),
        ticksOf(new Set(bundle.map((thread) => thread.id))),
      )}`,
    )
  }
  return codes.join(" ")
}

/** One lane's piece beside a row, read back from a gutter's code. */
export interface GutterPiece {
  readonly lane: Lane
  readonly starts: boolean
  /** It comes back to Claude here, on its end line. */
  readonly back: boolean
  /** It stops here, where its end was seen. */
  readonly stops: boolean
  /** The thread's id; `null` for a bundle. */
  readonly id: string | null
  /** How many threads the piece holds: more than one in a bundle. */
  readonly count: number
  readonly live: boolean
  readonly ticks: number
}

const PIECE = /^([123])([<>|=]+)(.*?)(~)?(?:\.(\d))?$/

/** The pieces of a gutter's code (`gutterOf`), in its order. */
export const piecesOf = (code: string): ReadonlyArray<GutterPiece> =>
  code === ""
    ? []
    : code.split(" ").flatMap((part): ReadonlyArray<GutterPiece> => {
        const match = PIECE.exec(part)
        if (match === null) return []
        const [, lane, relation = "", name = "", live, ticks] = match
        const bundle = name.startsWith("*")
        return [
          {
            lane: Number(lane) as Lane,
            starts: relation.includes("<"),
            back: relation.includes(">"),
            stops: relation.includes("|"),
            id: bundle ? null : decodeURIComponent(name),
            count: bundle ? Number(name.slice(1)) : 1,
            live: live === "~",
            ticks: ticks === undefined ? 0 : Number(ticks),
          },
        ]
      })

/**
 * The threads that pass beside a row holding `first` to `last`, in the order `t` goes through
 * them: by lane, then by start.
 */
export const threadsAt = (
  threads: ReadonlyArray<Thread>,
  first: number,
  last: number | null,
): ReadonlyArray<Thread> => {
  const high = last ?? Number.POSITIVE_INFINITY
  return threads
    .filter((thread) => thread.from <= high && (thread.to ?? Number.POSITIVE_INFINITY) >= first)
    .sort((a, b) => a.lane - b.lane || byFrom(a, b))
}

/**
 * The thread `t` (`step` 1) or `Shift+T` (`-1`) opens among `here`, after `last` (the one opened
 * before); the first (or the last) when `last` is not among them. `null` when none passes.
 */
export const nextThread = (
  here: ReadonlyArray<Thread>,
  last: string | null,
  step: 1 | -1,
): Thread | null => {
  if (here.length === 0) return null
  const at = here.findIndex((thread) => thread.id === last)
  if (at < 0) return (step === 1 ? here[0] : here.at(-1)) ?? null
  return here[(at + step + here.length) % here.length] ?? null
}
