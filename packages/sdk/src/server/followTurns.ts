import { Clock, Effect, Stream } from "effect"
import {
  isSleeping,
  type ResultDeclared,
  type RunResult,
  type SessionEntry,
  type Text,
  type TurnFinished,
  type Usage,
} from "../contracts/index.ts"
import { RunFailed, type RunScope } from "./Runs.ts"
import type { OwnSession } from "./Sessions.ts"

/**
 * How a run follows the session it opened, answer by answer, for a kind whose run is one
 * conversation with Claude (an agent, a session Buddy launched).
 *
 * How one answer of such a session ended, read from its conversation:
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

/** The run's wait while its session sleeps: the session's deadline is its `until`. */
const SLEEP_WAIT = "sleep"

/** What the run says, in the words of its kind. */
export interface FollowWords {
  /** Why it waits while its session sleeps. */
  readonly asleep: Text
  /** Its session is gone: it can no longer be followed. */
  readonly lost: Text
}

/**
 * Follows `session` for `scope` from `start`, `onEnded` saying at the end of each answer whether
 * the next one is followed too. While Claude sleeps, the run waits, not for me, until the
 * session's deadline, and goes on when it wakes: `onEnded` is not asked. What each answer cost is
 * added to the run's usage. Entries at or before `start.since` only feed the state.
 */
export const followTurns = <E, R>(
  scope: RunScope,
  session: OwnSession,
  start: FollowState,
  words: FollowWords,
  onEnded: (end: Exclude<TurnEnd, { readonly _tag: "Asleep" }>) => Effect.Effect<boolean, E, R>,
): Effect.Effect<void, E | RunFailed, R> =>
  Effect.gen(function* () {
    const lost = () => new RunFailed({ message: words.lost })
    let state = start
    let done = false
    yield* session.watch.pipe(
      Stream.mapError(lost),
      Stream.runForEachWhile((entry) =>
        Effect.gen(function* () {
          const [next, step] = advance(state, entry)
          state = next
          if (step === null) return true
          if (step._tag === "Woke") {
            yield* scope.unwait(SLEEP_WAIT)
            return true
          }
          const { end, usage } = step.ended
          yield* scope.addUsage(usage)
          if (end._tag === "Asleep") {
            const { sleep } = yield* session.summary.pipe(Effect.mapError(lost))
            yield* scope.wait({
              id: SLEEP_WAIT,
              reason: words.asleep,
              forMe: false,
              until: sleep?.deadline ?? null,
            })
            return true
          }
          const goOn = yield* onEnded(end)
          done = !goOn
          return goOn
        }),
      ),
    )
    // The conversation ended before an answer did: its session was removed.
    if (!done) return yield* lost()
  })

/**
 * Where a follower starts on a session that already exists: after its history, which the core
 * replays (and dates anew) when it loads the session after a restart. Loads it first, so that
 * `since` is after the replay. A session that still sleeps wakes the run with it; one that woke
 * meanwhile takes the run's wait away.
 */
export const followAgain = (
  scope: RunScope,
  session: OwnSession,
  words: FollowWords,
): Effect.Effect<FollowState, RunFailed> =>
  Effect.gen(function* () {
    const loaded = yield* session.summary.pipe(
      Effect.mapError(() => new RunFailed({ message: words.lost })),
    )
    yield* session.watch.pipe(Stream.runHead, Effect.ignore)
    const now = yield* Clock.currentTimeMillis
    const asleep = isSleeping(loaded.sleep)
    const waited = scope.run.waits.some((it) => it._tag === "Kind" && it.id === SLEEP_WAIT)
    if (!asleep && waited) yield* scope.unwait(SLEEP_WAIT)
    return { ...followFrom(now, loaded.costUsd), asleep }
  })
