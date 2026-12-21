/**
 * What a loop reads of its session's conversation, entry by entry: which turn is a round of the
 * loop (its labelled message), which message is mine (neither the loop's nor a wake-up), what a
 * round declared and cost. Pure.
 */
import {
  isTextKey,
  parsePluginMessage,
  parseWakeMessage,
  type ResultDeclared,
  type SessionEntry,
  type Text,
  type TurnFinished,
} from "@daive/sdk/contracts"
import { LoopsMessages } from "../../messages.ts"

/** The label of the loop's message of round `n`, drawn as a line of its own (`Round 7`). */
export const roundLabel = (n: number): Text => LoopsMessages.text("round.label", { n })

const ROUND_LABEL_KEY = `${LoopsMessages.namespace}.round.label`

/** The round a label names, if it is the loop's. */
export const roundOfLabel = (label: Text): number | null => {
  if (!isTextKey(label) || label.key !== ROUND_LABEL_KEY) return null
  const n = label.params?.n
  return typeof n === "number" ? n : null
}

/** A round's turn, ended: how, what it declared during it, what it cost. */
export interface RoundEnded {
  readonly n: number
  readonly finished: TurnFinished
  readonly declared: ResultDeclared | null
  readonly usd: number
}

/** What a loop knows of its session between two entries. */
export interface Follow {
  /** Entries at or before it are history, read again after a restart: they change nothing. */
  readonly since: number
  /** The session's running cost when its last turn ended (`TurnFinished.costUsd` is a total). */
  readonly cost: number
  /** A turn is under way: a message started it, and it has not finished. */
  readonly busy: boolean
  /** The round whose turn is under way; `null` for a turn of mine or a wake-up. */
  readonly ours: number | null
  /** What the turn under way declared. */
  readonly declared: ResultDeclared | null
  /** The last round's turn that ended. */
  readonly ended: RoundEnded | null
  /** When I last wrote to it. */
  readonly mineAt: number | null
  /** The round Claude's next wake-up opens, once a round of it ended asleep; `null`: none. */
  readonly wake: number | null
  /** When Claude's last wake-up came. */
  readonly wokeAt: number | null
  /** Its conversation is gone (the session was closed or removed). */
  readonly lost: boolean
}

/** A follower of a session that cost `cost` at `since`. */
export const followFrom = (since: number, cost: number): Follow => ({
  since,
  cost,
  busy: false,
  ours: null,
  declared: null,
  ended: null,
  mineAt: null,
  wake: null,
  wokeAt: null,
  lost: false,
})

/** The follower once the turn of round `n` is known to be under way (a restart came during it). */
export const followTurn = (state: Follow, n: number): Follow => ({
  ...state,
  busy: true,
  ours: n,
  declared: null,
})

/** The follower once a round ended asleep: Claude's wake-up opens round `n`. */
export const followWake = (state: Follow, n: number): Follow => ({ ...state, wake: n })

/** A message of mine, as the loop keeps it. */
export interface Mine {
  readonly text: string
  readonly at: number
}

/**
 * One entry of the conversation: the next state, and my message when the entry is one. The loop's
 * own messages are labelled (`parsePluginMessage`); a wake-up is Daive's (`parseWakeMessage`); any
 * other message is mine, the text after a cancelled wake-up's block included. A message of mine
 * that comes while a round's turn is under way leaves that turn the round's. A wake-up's turn is
 * the round `wake` names, when a round fell asleep; my message instead cancels that round.
 */
export const advanceFollow = (
  state: Follow,
  entry: SessionEntry,
): readonly [Follow, Mine | null] => {
  if (entry.at <= state.since) return [state, null]
  const event = entry.event
  switch (event._tag) {
    case "UserMessage": {
      const labelled = parsePluginMessage(event.text)
      if (labelled !== null) {
        const n = roundOfLabel(labelled.label)
        return [{ ...state, busy: true, ours: n, declared: null }, null]
      }
      const wake = parseWakeMessage(event.text)
      if (wake !== null && !wake.cancelled) {
        return [
          { ...state, busy: true, ours: state.wake, declared: null, wake: null, wokeAt: entry.at },
          null,
        ]
      }
      const text = (wake === null ? event.text : wake.rest).trim()
      const ours = state.busy ? state.ours : null
      const next: Follow = {
        ...state,
        busy: true,
        ours,
        declared: ours === null ? null : state.declared,
        mineAt: entry.at,
        wake: null,
      }
      return [next, text === "" ? null : { text, at: entry.at }]
    }
    case "ResultDeclared":
      return [{ ...state, declared: event }, null]
    case "TurnFinished": {
      const cost = event.costUsd ?? state.cost
      const usd = Math.max(0, cost - state.cost)
      const ended =
        state.ours === null
          ? state.ended
          : { n: state.ours, finished: event, declared: state.declared, usd }
      return [{ ...state, cost, busy: false, ours: null, declared: null, ended }, null]
    }
    default:
      return [state, null]
  }
}
