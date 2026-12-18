/**
 * What a turn draws, one row each, with keys that never change; and where the block Claude is
 * writing lands among them. Pure: the conversation draws it, a row at a time.
 */
import type { SessionDraft } from "@daive/sdk/contracts"
import { GROUP_FROM, type Item, isRequestTool, type ToolItem } from "./conversationModel.ts"
import type { Density } from "./densityModel.ts"
import { isFailedResult } from "./toolLooks.ts"
import type { Turn } from "./turnsModel.ts"

/** A block of Claude's answer: what it wrote, or what it thought. */
export type AnswerItem = Extract<Item, { readonly kind: "assistant" | "thinking" }>

/** What is being written, where it lands, and what stays of it once stopped. */
export interface Writing {
  /** The key of the turn it lands in: the turn of its first draft. */
  readonly turn: string
  /** Its rank among the blocks of text and of thinking of that turn. */
  readonly rank: number
  readonly block: "text" | "thinking"
  readonly text: string
  /** When its text last grew, epoch milliseconds. */
  readonly at: number
  /** I stopped it: what it wrote stays until my next message. */
  readonly cut: boolean
}

/** Where a writing lands, without its text: what a turn draws changes only when it moves. */
export type WritingPlace = Pick<Writing, "turn" | "rank" | "block" | "cut">

/** One row of a turn. */
export type Row =
  /** A message, a card, a call that stands on its own line. */
  | { readonly kind: "item"; readonly key: `${number}`; readonly item: Item }
  /** The header of `GROUP_FROM` calls or more in a row; its calls follow while it is open. */
  | {
      readonly kind: "run"
      readonly key: `run-${number}`
      readonly calls: ReadonlyArray<ToolItem>
      readonly failed: number
      readonly running: ToolItem | null
      readonly asks: boolean
      /** Whether its calls follow: what I chose, else open while one of them runs. */
      readonly open: boolean
    }
  /** A call's line; `run`: the key of its group's header, `null` when alone. */
  | {
      readonly kind: "call"
      readonly key: `call-${number}`
      readonly item: ToolItem
      readonly run: string | null
    }
  /** A block of the answer: landed, being written, or both while its entry comes. */
  | {
      readonly kind: "answer"
      readonly key: `answer-${string}-${number}`
      readonly rank: number
      readonly landed: AnswerItem | null
      readonly writing: WritingPlace | null
    }
  /** What `summary` folds between two rows it keeps (« 9 steps »): `count` leaves thinking out. */
  | {
      readonly kind: "steps"
      readonly key: `steps-${number}`
      readonly count: number
      readonly items: ReadonlyArray<Item>
    }

export interface RowsOptions {
  /** How much is drawn; `normal` when absent. */
  readonly density?: Density | undefined
  /**
   * A call that stands on its own line: one that started a task (its line is the task's), one of
   * a tool whose card a plugin shows open.
   */
  readonly standsAlone: (call: ToolItem) => boolean
  /** Whether the run `key` is open: what I chose, else `byDefault` (open while one of its calls runs). */
  readonly isOpen: (key: string, byDefault: boolean) => boolean
  readonly writing: WritingPlace | null
  /** From which `seq` calls may still run (`liveFrom`). */
  readonly from: number
  /** The `seq` of the search hit shown: the run that holds it opens. */
  readonly hit: number | null
}

/** A call whose request the person still has to answer. */
const asks = (tool: ToolItem) => tool.request !== null && tool.request.answer === null

/**
 * The calls that stand on their own line, never in a group: the plan, a subagent, a launch Claude
 * drafted (its card, then its runs, show under it).
 */
const STANDS_ALONE: ReadonlySet<string> = new Set([
  "TodoWrite",
  "Task",
  "Agent",
  "mcp__daive__core_launch",
])

const isAnswer = (item: Item): item is AnswerItem =>
  item.kind === "assistant" || item.kind === "thinking"

/** Whether `item` is a call that may join a group. */
const groupable = (item: Item, standsAlone: (call: ToolItem) => boolean): item is ToolItem =>
  item.kind === "tool" &&
  !asks(item) &&
  !isRequestTool(item.use.tool) &&
  !STANDS_ALONE.has(item.use.tool) &&
  !standsAlone(item)

/** Whether `a` and `b` hold the very same objects, in the same order. */
const sameObjects = <A>(a: ReadonlyArray<A>, b: ReadonlyArray<A>) =>
  a.length === b.length && a.every((one, index) => one === b[index])

const samePlace = (a: WritingPlace | null, b: WritingPlace | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.turn === b.turn &&
    a.rank === b.rank &&
    a.block === b.block &&
    a.cut === b.cut)

/** Whether two rows of the same key draw the same. */
const sameRow = (a: Row, b: Row): boolean => {
  switch (a.kind) {
    case "item":
      return b.kind === "item" && a.item === b.item
    case "call":
      return b.kind === "call" && a.item === b.item && a.run === b.run
    case "run":
      return (
        b.kind === "run" &&
        a.open === b.open &&
        a.asks === b.asks &&
        a.failed === b.failed &&
        a.running === b.running &&
        sameObjects(a.calls, b.calls)
      )
    case "answer":
      return (
        b.kind === "answer" &&
        a.rank === b.rank &&
        a.landed === b.landed &&
        samePlace(a.writing, b.writing)
      )
    case "steps":
      return b.kind === "steps" && a.count === b.count && sameObjects(a.items, b.items)
  }
}

/** The subagents' tools: their call is the start of a task, which `summary` keeps. */
const TASK_TOOLS: ReadonlySet<string> = new Set(["Task", "Agent"])

/**
 * What `summary` keeps of an answer, besides its last text: what waits for me, an error, a result
 * declared, a task's start and end, Daive's sentences, the end of the answer.
 */
const keptInSummary = (item: Item, standsAlone: (call: ToolItem) => boolean): boolean => {
  switch (item.kind) {
    case "tool":
      return (
        asks(item) ||
        standsAlone(item) ||
        TASK_TOOLS.has(item.use.tool) ||
        (item.result !== null && isFailedResult(item.result))
      )
    case "request":
      return item.answer === null
    case "assistant":
    case "thinking":
      return false
    default:
      return true
  }
}

/**
 * The rank of the block of text `summary` shows in `turn`: the one being written, else the last
 * that landed; `-1` when none.
 */
const lastTextOf = (turn: Turn, writing: WritingPlace | null): number => {
  if (writing !== null && !writing.cut && writing.block === "text") return writing.rank
  let rank = 0
  let last = -1
  for (const item of turn.answer) {
    if (!isAnswer(item)) continue
    if (item.kind === "assistant") last = rank
    rank++
  }
  return last
}

/** The keys of the runs of `answer`, in order: what a turn reads of my folds. */
export const runKeysOf = (
  answer: ReadonlyArray<Item>,
  standsAlone: (call: ToolItem) => boolean,
): ReadonlyArray<string> => {
  const keys: Array<string> = []
  let first: ToolItem | null = null
  let length = 0
  const flush = () => {
    if (first !== null && length >= GROUP_FROM) keys.push(`run-${first.seq}`)
    first = null
    length = 0
  }
  for (const item of answer) {
    if (groupable(item, standsAlone)) {
      if (first === null) first = item
      length++
    } else flush()
  }
  flush()
  return keys
}

/**
 * What `turn` draws, one row each: its message first, then its answer. From `GROUP_FROM` calls in
 * a row on, a `run` header comes first, its calls follow while it is open; fewer calls stand alone,
 * on the same keys (`call-<seq>`), so that a group that forms keeps their nodes. A block of text or
 * thinking is `answer-<turn>-<rank>`, drawn and written on the same key; the block being written
 * comes last until it lands. In `everything`, no group forms: every call is its `call-<seq>` row.
 * In `summary` (unless the turn holds `hit`), what it does not keep folds into `steps-<seq>` rows,
 * one per run between two rows it keeps, and a block of thinking being written is not drawn. Rows
 * equal to `before`'s are those very objects, and `before` itself when nothing changed.
 */
export const rowsOf = (
  turn: Turn,
  options: RowsOptions,
  before: ReadonlyArray<Row> = [],
): ReadonlyArray<Row> => {
  const known = new Map(before.map((row) => [row.key, row]))
  const rows: Array<Row> = []
  const add = (row: Row) => {
    const old = known.get(row.key)
    rows.push(old !== undefined && sameRow(old, row) ? old : row)
  }
  const { writing, hit } = options
  const density = options.density ?? "normal"
  // The search hit, or the entry I was sent to, is drawn: its turn reads as `normal`.
  const summary = density === "summary" && hit === null
  const groups = density !== "everything"
  const writingHere = writing !== null && writing.turn === turn.key ? writing : null
  const lastText = summary ? lastTextOf(turn, writingHere) : -1
  if (turn.message !== null) add({ kind: "item", key: `${turn.message.seq}`, item: turn.message })

  let run: Array<ToolItem> = []
  const flush = () => {
    const [first] = run
    if (first !== undefined && run.length >= GROUP_FROM) {
      const key = `run-${first.seq}` as const
      const running = run.find((call) => call.result === null) ?? null
      const live = running !== null && running.seq >= options.from
      const open =
        options.isOpen(key, live) || (hit !== null && run.some((call) => call.seq === hit))
      add({
        kind: "run",
        key,
        calls: run,
        failed: run.filter((call) => call.result !== null && isFailedResult(call.result)).length,
        running,
        asks: run.some(asks),
        open,
      })
      if (open)
        for (const call of run) add({ kind: "call", key: `call-${call.seq}`, item: call, run: key })
    } else {
      for (const call of run) add({ kind: "call", key: `call-${call.seq}`, item: call, run: null })
    }
    run = []
  }

  let steps: Array<Item> = []
  const flushSteps = () => {
    const [first] = steps
    const count = steps.filter((item) => item.kind !== "thinking").length
    if (first !== undefined && count > 0)
      add({ kind: "steps", key: `steps-${first.seq}`, count, items: steps })
    steps = []
  }

  let rank = 0
  let cutDrawn = false
  /** What I stopped stays before the end of its answer, on the key it was written on. */
  const addWriting = (place: WritingPlace) =>
    add({
      kind: "answer",
      key: `answer-${turn.key}-${place.rank}`,
      rank: place.rank,
      landed: null,
      writing: place,
    })
  for (const item of turn.answer) {
    if (summary) {
      const shown = isAnswer(item)
        ? item.kind === "assistant" && rank === lastText
        : keptInSummary(item, options.standsAlone)
      if (!shown) {
        if (isAnswer(item)) rank++
        steps.push(item)
        continue
      }
      flushSteps()
    } else if (groupable(item, options.standsAlone)) {
      if (groups) run.push(item)
      else add({ kind: "call", key: `call-${item.seq}`, item, run: null })
      continue
    }
    flush()
    if (
      item.kind === "end" &&
      writingHere !== null &&
      writingHere.cut &&
      !cutDrawn &&
      writingHere.rank >= rank
    ) {
      addWriting(writingHere)
      cutDrawn = true
    }
    if (isAnswer(item)) {
      add({
        kind: "answer",
        key: `answer-${turn.key}-${rank}`,
        rank,
        landed: item,
        writing: writingHere?.rank === rank ? writingHere : null,
      })
      rank++
    } else {
      add({ kind: "item", key: `${item.seq}`, item })
    }
  }
  flush()
  flushSteps()
  // `summary` hides a block of thinking being written; what I stopped stays.
  const drawsWriting =
    !summary || writingHere === null || writingHere.cut || writingHere.block === "text"
  if (writingHere !== null && drawsWriting && !cutDrawn && writingHere.rank >= rank)
    addWriting(writingHere)
  return sameObjects(rows, before) ? before : rows
}

/** The `seq` a row stands at: its item's, its first call's; `Infinity` while written. */
export const seqOfRow = (row: Row): number => {
  switch (row.kind) {
    case "item":
    case "call":
      return row.item.seq
    case "run":
      return row.calls[0]?.seq ?? Number.POSITIVE_INFINITY
    case "answer":
      return row.landed?.seq ?? Number.POSITIVE_INFINITY
    case "steps":
      return row.items[0]?.seq ?? Number.POSITIVE_INFINITY
  }
}

/** How long the last text of a block stays once its draft went, while its entry comes. */
export const LANDING_MS = 300

/** The blocks of text and of thinking of `turn`, in order. */
const answersOf = (turn: Turn | undefined): ReadonlyArray<AnswerItem> =>
  turn === undefined ? [] : turn.answer.filter(isAnswer)

/** Whether the block of `writing` has landed: its turn holds a block at its rank. */
const landed = (writing: Writing, turns: ReadonlyArray<Turn>) =>
  answersOf(turns.find((turn) => turn.key === writing.turn)).length > writing.rank

/** The turns from the one `writing` lands in on: where what stops it and what follows come. */
const turnsFrom = (writing: Writing, turns: ReadonlyArray<Turn>) => {
  const at = turns.findIndex((turn) => turn.key === writing.turn)
  return at < 0 ? [] : turns.slice(at)
}

/** The `seq` of the end I stopped, from the turn `writing` lands in on; `null` when none came. */
const stopOf = (writing: Writing, turns: ReadonlyArray<Turn>): number | null => {
  for (const turn of turnsFrom(writing, turns)) {
    const stopped = turn.answer.find((item) => item.kind === "end" && item.stoppedAt !== null)
    if (stopped !== undefined) return stopped.seq
  }
  return null
}

/** Whether a message of mine came after the entry `seq`. */
const mineAfter = (turns: ReadonlyArray<Turn>, seq: number) =>
  turns.some((turn) => turn.message?.kind === "user" && turn.message.seq > seq)

/**
 * Whether `draft` is of a block that already landed in `turn` (the draft and the entries come by
 * two streams): its last block of that kind starts with it, and no end came after it.
 */
const landedAlready = (draft: SessionDraft, turn: Turn | undefined) => {
  if (turn === undefined) return false
  const kind = draft.block === "text" ? "assistant" : "thinking"
  const at = turn.answer.findLastIndex((item) => item.kind === kind)
  const item = turn.answer[at]
  return (
    item !== undefined &&
    isAnswer(item) &&
    item.text.startsWith(draft.text) &&
    !turn.answer.slice(at + 1).some((after) => after.kind === "end")
  )
}

/**
 * What is being written now, from what was (`last`), the draft the server sends, and the turns:
 * - a draft of a new block lands in the last turn, at the rank after its blocks; the same block
 *   growing keeps its turn and its rank, whatever entries come between (a notice, a command, a
 *   message that opens a turn);
 * - once its entry landed, nothing: the row reads the entry, on the same key;
 * - the draft gone before its entry (two streams), its last text, until the entry comes or
 *   `LANDING_MS` passed (`at`);
 * - an end I stopped ("Stop") come meanwhile, that last text `cut`, until my next message: the
 *   server forgets it, the page keeps it.
 * `last` itself while nothing changed.
 */
export const writingOf = (
  last: Writing | null,
  draft: SessionDraft | null,
  turns: ReadonlyArray<Turn>,
  now: number,
): Writing | null => {
  if (draft === null || draft.text.trim() === "") {
    if (last === null || landed(last, turns)) return null
    const stop = stopOf(last, turns)
    if (last.cut) return stop !== null && !mineAfter(turns, stop) ? last : null
    if (now - last.at >= LANDING_MS) return null
    return stop === null ? last : { ...last, cut: true }
  }
  if (last !== null && last.block === draft.block && draft.text.startsWith(last.text)) {
    if (landed(last, turns)) return null
    return draft.text === last.text ? last : { ...last, text: draft.text, at: now }
  }
  const turn = turns.at(-1)
  if (landedAlready(draft, turn)) return null
  const key = turn?.key ?? ""
  const next = answersOf(turn).length
  // A block that starts while the one before has not landed yet comes after it.
  const rank =
    last !== null && last.turn === key && !landed(last, turns)
      ? Math.max(next, last.rank + 1)
      : next
  return { turn: key, rank, block: draft.block, text: draft.text, at: now, cut: false }
}

/** Where `writing` lands, as a turn draws it: `before` while it did not move. */
export const placeOf = (
  writing: Writing | null,
  before: WritingPlace | null,
): WritingPlace | null => {
  if (writing === null) return null
  const place = { turn: writing.turn, rank: writing.rank, block: writing.block, cut: writing.cut }
  return samePlace(before, place) ? before : place
}

/** How many rows of a turn are drawn at most, groups open included: the end, or a slice I asked. */
export const ROWS_SHOWN = 120

/** How far the slice at the end moves at once while I follow it. */
export const ROWS_STEP = 60

/** A slice of a turn's rows drawn, by `seq` (`seqOfRow`), inclusive; `toSeq` is `Infinity` for the end. */
export interface Shown {
  readonly fromSeq: number
  readonly toSeq: number
}

/** Every row: a turn short enough to draw whole. */
const ALL: ReadonlyArray<Shown> = [
  { fromSeq: Number.NEGATIVE_INFINITY, toSeq: Number.POSITIVE_INFINITY },
]

const isIn = (seq: number, slice: Shown) => seq >= slice.fromSeq && seq <= slice.toSeq

/** The slice of the rows `from` to `to` (indices, inclusive). */
const sliceOf = (seqs: ReadonlyArray<number>, from: number, to: number): Shown => ({
  fromSeq: seqs[from] ?? Number.NEGATIVE_INFINITY,
  toSeq: seqs[to] ?? Number.POSITIVE_INFINITY,
})

/** The first index whose row stands at `seq` or after; `seqs.length` when none. */
const indexFrom = (seqs: ReadonlyArray<number>, seq: number) => {
  const at = seqs.findIndex((one) => one >= seq)
  return at < 0 ? seqs.length : at
}

/**
 * `slices` in order, those that overlap made one; `before` when the same. Slices that only touch
 * stay apart: the end moving on never takes with it the rows I asked for above it.
 */
const merged = (
  slices: ReadonlyArray<Shown>,
  before: ReadonlyArray<Shown>,
): ReadonlyArray<Shown> => {
  const sorted = [...slices].sort((a, b) => a.fromSeq - b.fromSeq)
  const out: Array<Shown> = []
  for (const slice of sorted) {
    const last = out.at(-1)
    if (last !== undefined && slice.fromSeq <= last.toSeq) {
      out[out.length - 1] = { fromSeq: last.fromSeq, toSeq: Math.max(last.toSeq, slice.toSeq) }
    } else out.push(slice)
  }
  const same =
    out.length === before.length &&
    out.every((one, index) => {
      const old = before[index]
      return old !== undefined && old.fromSeq === one.fromSeq && old.toSeq === one.toSeq
    })
  return same ? before : out
}

/**
 * The slices of `rows` drawn: the end, and what I opened, searched or was sent to (`wanted`, a
 * `seq`). The end shows the last `ROWS_SHOWN` rows at first; while I am at the bottom it moves on
 * by `ROWS_STEP` once it holds `ROWS_SHOWN + ROWS_STEP`; higher up, it does not move. The slices
 * of `before` stay; `before` itself when nothing changed. A turn that fits (another density folded
 * it) is drawn whole: its caller keeps `before` for when it is long again.
 */
export const shownRows = (
  rows: ReadonlyArray<Row>,
  reading: {
    readonly atBottom: boolean
    readonly before: ReadonlyArray<Shown>
    readonly wanted: number | null
  },
): ReadonlyArray<Shown> => {
  const { atBottom, before, wanted } = reading
  if (rows.length <= ROWS_SHOWN) return ALL
  const seqs = rows.map(seqOfRow)
  const count = seqs.length
  const end = before.find((slice) => slice.toSeq === Number.POSITIVE_INFINITY)
  let start =
    end === undefined
      ? Math.max(0, count - ROWS_SHOWN)
      : Math.min(indexFrom(seqs, end.fromSeq), Math.max(0, count - 1))
  if (atBottom) while (count - start >= ROWS_SHOWN + ROWS_STEP) start += ROWS_STEP
  const slices: Array<Shown> = before.filter((slice) => slice.toSeq !== Number.POSITIVE_INFINITY)
  slices.push({ fromSeq: seqs[start] ?? Number.NEGATIVE_INFINITY, toSeq: Number.POSITIVE_INFINITY })
  if (wanted !== null && !slices.some((slice) => isIn(wanted, slice))) {
    const at = Math.max(
      0,
      seqs.findLastIndex((seq) => seq <= wanted),
    )
    const from = Math.max(0, at - ROWS_STEP)
    slices.push(sliceOf(seqs, from, Math.min(count - 1, from + ROWS_SHOWN - 1)))
  }
  return merged(slices, before)
}

/** A run of rows drawn, and how many rows are hidden before it. */
export interface ShownPart {
  /** Hidden rows before it: "Show 412 earlier steps". */
  readonly hidden: number
  /** Its place in `shown`. */
  readonly slice: number
  readonly rows: ReadonlyArray<Row>
}

/** `rows` cut by `shown`: each slice's rows, and how many hide before it. */
export const shownParts = (
  rows: ReadonlyArray<Row>,
  shown: ReadonlyArray<Shown>,
): ReadonlyArray<ShownPart> => {
  const parts: Array<ShownPart> = []
  let hidden = 0
  let current: { slice: number; rows: Array<Row>; hidden: number } | null = null
  for (const row of rows) {
    const seq = seqOfRow(row)
    const slice = shown.findIndex((one) => isIn(seq, one))
    if (slice < 0) {
      if (current !== null) parts.push(current)
      current = null
      hidden++
      continue
    }
    if (current === null || current.slice !== slice) {
      if (current !== null) parts.push(current)
      current = { slice, rows: [], hidden }
      hidden = 0
    }
    current.rows.push(row)
  }
  if (current !== null) parts.push(current)
  return parts
}

/** `shown` and the `ROWS_SHOWN` rows right above its slice `index` ("Show 412 earlier steps"). */
export const showEarlier = (
  rows: ReadonlyArray<Row>,
  shown: ReadonlyArray<Shown>,
  index: number,
): ReadonlyArray<Shown> => {
  const slice = shown[index]
  if (slice === undefined) return shown
  const seqs = rows.map(seqOfRow)
  const to = indexFrom(seqs, slice.fromSeq) - 1
  if (to < 0) return shown
  return merged([...shown, sliceOf(seqs, Math.max(0, to - ROWS_SHOWN + 1), to)], shown)
}

/** `shown` and the first `ROWS_SHOWN` rows ("Show the start"). */
export const showStart = (
  rows: ReadonlyArray<Row>,
  shown: ReadonlyArray<Shown>,
): ReadonlyArray<Shown> => {
  const seqs = rows.map(seqOfRow)
  if (seqs.length === 0) return shown
  return merged([...shown, sliceOf(seqs, 0, Math.min(seqs.length, ROWS_SHOWN) - 1)], shown)
}
