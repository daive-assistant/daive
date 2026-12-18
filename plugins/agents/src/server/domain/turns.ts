import type {
  ResultDeclared,
  RunResult,
  SessionEntry,
  TurnFinished,
  Usage,
} from "@daive/sdk/contracts"

/**
 * How one answer of an agent's session ended, read from its conversation:
 * - `Declared`: Claude declared its result; `verdict` is `null` when the spec asked none.
 * - `Silent`: it ended without declaring one.
 * - `Limit`: it stopped at its turn limit (`maxTurns`).
 * - `Failed`: Claude Code reported an error, in its own words (scrubbed by the core).
 * - `Asleep`: Claude fell asleep (`sleep_until`): the session waits, without a process, for what
 *   wakes it.
 */
export type TurnEnd =
  | {
      readonly _tag: "Declared"
      readonly verdict: RunResult | null
      readonly data: { readonly [key: string]: unknown }
    }
  | { readonly _tag: "Silent" }
  | { readonly _tag: "Limit" }
  | { readonly _tag: "Failed"; readonly error: string }
  | { readonly _tag: "Asleep" }

/** What a follower knows between two entries. */
export interface FollowState {
  /** Only entries after it count: what happened before was followed already. */
  readonly since: number
  /** The result declared during the answer under way, if any. */
  readonly declared: ResultDeclared | null
  /** What the session cost when the last answer ended (`TurnFinished.costUsd` is a running total). */
  readonly cost: number
  /** The last answer ended asleep, and nothing came since: what comes next woke it. */
  readonly asleep: boolean
}

/** What a follower does at the end of an answer. */
export interface Ended {
  readonly end: TurnEnd
  /** What this answer added to the run's usage. */
  readonly usage: Usage
}

/** A follower that counts what happens after `since`, the session having cost `cost` then. */
export const followFrom = (since: number, cost: number): FollowState => ({
  since,
  declared: null,
  cost,
  asleep: false,
})

/**
 * What one entry tells a follower: the end of an answer (`Ended`), or that the session, asleep,
 * woke up (its wake-up message, my message, or its sleep cancelled).
 */
export type Step = { readonly _tag: "Ended"; readonly ended: Ended } | { readonly _tag: "Woke" }

const endOf = (finished: TurnFinished, declared: ResultDeclared | null): TurnEnd => {
  // The core says when an answer stopped at the session's turn limit (`maxTurns`).
  if (finished.limit === "turns") return { _tag: "Limit" }
  if (finished.error !== null) return { _tag: "Failed", error: finished.error }
  if (finished.asleep === true) return { _tag: "Asleep" }
  return declared === null
    ? { _tag: "Silent" }
    : { _tag: "Declared", verdict: declared.verdict, data: declared.data }
}

/**
 * One entry of the session's conversation: the next state, and how the answer ended when this
 * entry ends one, or that it woke when it was asleep. Pure. Entries at or before `since` are history: a follower that comes back after
 * a restart reads the conversation again from its start, and must not act on answers it already
 * followed. A result counts for the answer it was declared in; the next answer starts clean.
 */
export const advance = (
  state: FollowState,
  entry: SessionEntry,
): readonly [FollowState, Step | null] => {
  if (entry.at <= state.since) return [state, null]
  const event = entry.event
  switch (event._tag) {
    case "UserMessage":
    case "SleepCancelled":
      return state.asleep ? [{ ...state, asleep: false }, { _tag: "Woke" }] : [state, null]
    case "ResultDeclared":
      return [{ ...state, declared: event }, null]
    case "TurnFinished": {
      const cost = event.costUsd ?? state.cost
      const usage: Usage = {
        costUsd: Math.max(0, cost - state.cost),
        durationMs: event.durationMs ?? 0,
        turns: 1,
      }
      const end = endOf(event, state.declared)
      return [
        { ...state, declared: null, cost, asleep: end._tag === "Asleep" },
        { _tag: "Ended", ended: { end, usage } },
      ]
    }
    default:
      return [state, null]
  }
}

/** The http(s) link a verdict names, if it is one. */
export const linkOf = (verdict: RunResult | null): string | null => {
  const url = verdict?.url ?? null
  return url !== null && /^https?:\/\//i.test(url) ? url : null
}
