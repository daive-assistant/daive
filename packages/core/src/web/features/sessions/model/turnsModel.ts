/**
 * A long conversation, turn by turn : the list of its turns
 * ("Turns"), the search in it, and which turns are drawn in full. Pure: `TurnsBar` and the
 * conversation draw it. The older turns fold into their line instead of a list library.
 */
import { turnAfter } from "@daive/sdk/contracts"
import { type Item, inputSummary, statedPurpose } from "./conversationModel.ts"
import { relativePath } from "./toolLooks.ts"

/**
 * How a turn went: under way, waiting for Claude's usage limit to reset, ended, ended on an error,
 * or cut short by a restart of Daive (its session came back `interrupted`).
 */
export type TurnStatus = "running" | "paused" | "done" | "failed" | "unfinished"

/**
 * A message of mine (or the action's first one) and all that answered it until the next; or,
 * before my first message, what the session showed first.
 */
export interface Turn {
  /** `turn-<seq of its first item>`: the same however much the conversation grows after it. */
  readonly key: string
  /** Its place in the conversation, from 1. */
  readonly number: number
  /** The message it starts at, `null` for what came before my first message. */
  readonly message: Extract<Item, { readonly kind: "user" | "prompt" }> | null
  /** The first line of that message that holds something; `""` when it holds none. */
  readonly firstLine: string | null
  /** What its answers cost, in dollars; `null` where none told. */
  readonly cost: number | null
  /** How many distinct files its calls edited or wrote. */
  readonly edits: number
  readonly status: TurnStatus
  /** The items after its message: the answer. */
  readonly answer: ReadonlyArray<Item>
}

/** How many of the last turns are drawn in full; the older ones fold into their line. */
export const RECENT_TURNS = 30

const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "NotebookEdit", "Write"])

const firstLineOf = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line !== "") ?? ""

const isMessage = (item: Item): item is Extract<Item, { readonly kind: "user" | "prompt" }> =>
  item.kind === "user" || item.kind === "prompt"

const pathOf = (input: unknown): string | null => {
  if (typeof input !== "object" || input === null) return null
  const record = input as Readonly<Record<string, unknown>>
  const path = record.file_path ?? record.notebook_path
  return typeof path === "string" && path !== "" ? path : null
}

const statusOf = (
  answer: ReadonlyArray<Item>,
  last: { readonly running: boolean; readonly paused: boolean; readonly cut: boolean },
): TurnStatus => {
  if (last.running) return last.paused ? "paused" : "running"
  if (answer.some((item) => item.kind === "end" && item.error !== null)) return "failed"
  return last.cut ? "unfinished" : "done"
}

/** Whether `a` and `b` hold the very same items, in the same order. */
const sameItems = (a: ReadonlyArray<Item>, b: ReadonlyArray<Item>) =>
  a.length === b.length && a.every((item, index) => item === b[index])

/**
 * The turns of `items`: each starts at a message (mine, or the action's first), but the first,
 * which holds what came before it, if anything. The last is `running` while the session is
 * `underWay` (`paused` when it waits for the limit of Claude), `unfinished` once a restart `cut` it.
 * A turn whose items are all `before`'s same objects, and whose place and status did not move, is
 * `before`'s turn: what draws it sees that nothing changed.
 */
export const turnsOf = (
  items: ReadonlyArray<Item>,
  last: {
    readonly underWay: boolean
    /** Its turn waits for Claude's usage limit to reset. */
    readonly paused?: boolean
    readonly cut: boolean
  },
  before: ReadonlyArray<Turn> = [],
): ReadonlyArray<Turn> => {
  // Counted as every side counts them (`turnAfter`): a plugin's « turn 4 » is this one.
  const groups: Array<Array<Item>> = []
  let turn = 0
  for (const item of items) {
    const next = turnAfter(turn, isMessage(item))
    if (next !== turn) groups.push([item])
    else groups.at(-1)?.push(item)
    turn = next
  }
  const known = new Map(before.map((turn) => [turn.key, turn]))
  const turns = groups.map((group, index): Turn => {
    const [first] = group
    const message = first !== undefined && isMessage(first) ? first : null
    const answer = message === null ? group : group.slice(1)
    const isLast = index === groups.length - 1
    const status = statusOf(
      answer,
      isLast
        ? { running: last.underWay, paused: last.paused === true, cut: last.cut }
        : { running: false, paused: false, cut: false },
    )
    const key = `turn-${first?.seq ?? 0}`
    const old = known.get(key)
    if (
      old !== undefined &&
      old.number === index + 1 &&
      old.status === status &&
      old.message === message &&
      sameItems(old.answer, answer)
    ) {
      return old
    }
    const costs = answer.flatMap((item) =>
      item.kind === "end" && item.costUsd !== null ? [item.costUsd] : [],
    )
    const edited = new Set(
      answer.flatMap((item) => {
        if (item.kind !== "tool" || !EDIT_TOOLS.has(item.use.tool)) return []
        const path = pathOf(item.use.input)
        return path === null ? [] : [path]
      }),
    )
    return {
      key,
      number: index + 1,
      message,
      firstLine:
        message === null
          ? null
          : message.kind === "user" && message.command !== undefined
            ? `! ${firstLineOf(message.command.command)}`
            : message.kind === "user" && message.review !== undefined
              ? // A review's header is no sentence: its row says the round (`roundShort`).
                firstLineOf(message.text.replace(/^<review [^\n]*$/m, ""))
              : firstLineOf(message.text),
      cost: costs.length === 0 ? null : costs.reduce((total, cost) => total + cost, 0),
      edits: edited.size,
      status,
      answer,
    }
  })
  return turns.length === before.length && turns.every((turn, index) => turn === before[index])
    ? before
    : turns
}

/** A search hit: the item that holds it, by its `seq`, and the turn it is in, by its key. */
export interface Hit {
  readonly turn: string
  readonly seq: number
}

/** `É` and `e` alike: lower case, without accents. */
export const searchable = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")

/**
 * Where `query` shows in `text`, as the search reads them (case and accents aside): the offsets
 * in `text` of each match, start included, end excluded, for the page to paint them.
 */
export const matchRangesOf = (
  text: string,
  query: string,
): ReadonlyArray<readonly [number, number]> => {
  const sought = searchable(query.trim())
  if (sought === "") return []
  // The searchable text, and for each of its characters the offset it comes from in `text`.
  let folded = ""
  const from: Array<number> = []
  let offset = 0
  for (const char of text) {
    const shown = searchable(char)
    for (let index = 0; index < shown.length; index++) from.push(offset)
    folded += shown
    offset += char.length
  }
  from.push(offset)
  const ranges: Array<readonly [number, number]> = []
  let at = folded.indexOf(sought)
  while (at !== -1) {
    const end = at + sought.length
    ranges.push([from[at] ?? 0, from[end] ?? text.length])
    at = folded.indexOf(sought, end)
  }
  return ranges
}

/** The texts of `item` a search reads: messages, answers, what calls were given and gave back. */
const textsOf = (item: Item, cwd: string): ReadonlyArray<string> => {
  switch (item.kind) {
    case "user":
    case "prompt":
    case "assistant":
    case "thinking":
      return [item.text]
    case "tool": {
      const summary = inputSummary(item.use.input)
      return [
        item.use.tool,
        summary,
        relativePath(summary, cwd),
        statedPurpose(item.use.input) ?? "",
        item.result?.text ?? "",
      ]
    }
    case "request":
      return [inputSummary(item.request.input), item.request.title ?? ""]
    case "end":
      return item.error === null ? [] : [item.error]
    default:
      return []
  }
}

/**
 * Where `query` is in `turns`, whatever its case and its accents: each item that holds it once,
 * in the order of the conversation; none for a blank query.
 */
export const searchTurns = (
  turns: ReadonlyArray<Turn>,
  query: string,
  cwd = "",
): ReadonlyArray<Hit> => {
  const sought = searchable(query.trim())
  if (sought === "") return []
  return turns.flatMap((turn) =>
    [...(turn.message === null ? [] : [turn.message]), ...turn.answer]
      .filter((item) => textsOf(item, cwd).some((text) => searchable(text).includes(sought)))
      .map((item) => ({ turn: turn.key, seq: item.seq })),
  )
}

/** How far, in pixels, a turn may start from where the conversation is read and still be there. */
const JUMP_SLACK = 4

/**
 * Where the turn after (`1`, `]`) or before (`-1`, `[`) the place read leads, among the `tops` of
 * the turns in order, `position` the top of what shows; `null` when no turn is that way.
 */
export const turnToJump = (
  tops: ReadonlyArray<number>,
  position: number,
  direction: 1 | -1,
): number | null =>
  (direction === 1
    ? tops.find((top) => top > position + JUMP_SLACK)
    : tops.findLast((top) => top < position - JUMP_SLACK)) ?? null

/**
 * Whether each of `turns` is drawn in full: the `recent` last ones, those I `opened`, by their
 * key, and the one of the search hit shown. The others fold into their line, so that a long
 * session mounts only what is read.
 */
export const fullTurns = (
  turns: ReadonlyArray<Turn>,
  opened: ReadonlySet<string>,
  hit: Hit | null,
  recent: number = RECENT_TURNS,
): ReadonlyArray<boolean> =>
  turns.map(
    (turn, index) =>
      index >= turns.length - recent || opened.has(turn.key) || hit?.turn === turn.key,
  )

/** The next hit from `current` in `direction`, round the list; `0` with none shown yet. */
export const stepHit = (
  count: number,
  current: number | null,
  direction: 1 | -1,
): number | null => {
  if (count === 0) return null
  if (current === null) return direction === 1 ? 0 : count - 1
  return (current + direction + count) % count
}
