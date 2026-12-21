/**
 * The turns of a conversation, counted once for every side: the page's turns (`turnsOf` of the
 * web) and the edits a plugin reads (`SessionEdit.turn`) say the same « turn 4 ». Pure.
 *
 * A turn opens at a message (mine, or the action's first); what the conversation showed before
 * the first message is a turn of its own, the first.
 */
import { commandInputOf, commandOutputOf, isCommandCaveat, ranCommandOf } from "./Command.ts"
import type { SessionEntry } from "./Session.ts"

/**
 * The turn of what comes after `previous` (the turn of the item shown before it, `0` before the
 * first): one more when it `opens` a turn, or when it is the first thing shown; the same otherwise.
 */
export const turnAfter = (previous: number, opens: boolean): number =>
  opens || previous === 0 ? previous + 1 : previous

/**
 * Where a conversation's count of turns is, entry after entry (`countTurn`): never changed once
 * made, a count that moves gives a new one.
 */
export interface TurnCount {
  /** The turn the last entry shown is in, `0` while nothing was shown. */
  readonly turn: number
  /** The calls shown so far, by id: one asked again stays at its place. */
  readonly calls: ReadonlySet<string>
  /** The requests shown so far, by id, on their call or on their own. */
  readonly requests: ReadonlySet<string>
  /** The last thing shown is a `!` command still without its output, which joins it. */
  readonly commandOpen: boolean
}

/** Nothing counted yet. */
export const NO_TURN: TurnCount = {
  turn: 0,
  calls: new Set(),
  requests: new Set(),
  commandOpen: false,
}

/** What `entry` did to the count: shown as a new item, and whether it opened a turn. */
export interface Counted {
  readonly count: TurnCount
  /** It opened a turn: a message of mine, or the action's first. */
  readonly opened: boolean
  /** It is a new item of the conversation, as the page shows it. */
  readonly shown: boolean
}

/** A message of mine: a new item, which opens a turn; a command alone waits for its output. */
const message = (count: TurnCount, text: string): Counted => {
  const command = ranCommandOf(text) ?? commandInputOf(text)
  return {
    count: {
      ...count,
      turn: turnAfter(count.turn, true),
      commandOpen: command !== null && !text.includes("<bash-stdout>"),
    },
    opened: true,
    shown: true,
  }
}

/** A new item that opens no turn. */
const item = (count: TurnCount, change: Partial<TurnCount> = {}): Counted => ({
  count: { ...count, ...change, turn: turnAfter(count.turn, false), commandOpen: false },
  opened: false,
  shown: true,
})

/** Nothing new shown. */
const none = (count: TurnCount): Counted => ({ count, opened: false, shown: false })

/**
 * The count after `entry`, as the page folds a conversation: Claude Code's note before a `!`
 * command shows nothing, the output of a terminal's `!` command joins its command, a call asked
 * again stays where it was, and a result, an answer to a request or a cancelled sleep go with what
 * they answer. Every other entry shows as an item, and a message of mine opens a turn.
 */
export const countTurn = (count: TurnCount, entry: SessionEntry): Counted => {
  const { event } = entry
  switch (event._tag) {
    case "UserMessage":
      if (isCommandCaveat(event.text)) return none(count)
      if (count.commandOpen && commandOutputOf(event.text) !== null) {
        return none({ ...count, commandOpen: false })
      }
      return message(count, event.text)
    case "ToolUse":
      return count.calls.has(event.id)
        ? none(count)
        : item(count, { calls: new Set([...count.calls, event.id]) })
    case "PermissionAsked": {
      const { id } = event.request
      if (count.requests.has(id)) return none(count)
      const requests = new Set([...count.requests, id])
      // On its call, it shows with it.
      return count.calls.has(id) ? none({ ...count, requests }) : item(count, { requests })
    }
    case "ToolResult":
    case "PermissionAnswered":
    case "SleepCancelled":
      return none(count)
    case "AssistantText":
    case "AssistantThinking":
    case "TurnFinished":
    case "SessionNotice":
    case "ResultDeclared":
    case "TaskEnded":
      return item(count)
    default:
      // A kind of event this count does not know would be skipped without a word: it fails here.
      return event satisfies never
  }
}

/** The turn of each of `entries`, in order: `0` for what comes before anything is shown. */
export const turnsOfEntries = (entries: ReadonlyArray<SessionEntry>): ReadonlyArray<number> => {
  let count = NO_TURN
  return entries.map((entry) => {
    count = countTurn(count, entry).count
    return count.turn
  })
}
