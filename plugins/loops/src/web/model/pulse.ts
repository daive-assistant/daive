/**
 * The pulse of a loop, pure: one column per beat (a round, or rounds in a row that found nothing),
 * the curve of its number above them, the rounds of its list, the line of what it does now and
 * the sentence it ends with. No React: the components draw what this computes.
 */
import {
  activeMs,
  type Beat,
  isWatch,
  type LoopPlan,
  type LoopView,
  type Round,
  spentUsd,
} from "../../shared/loop.ts"
import { isBetter, type Until } from "../../shared/until.ts"

/** The pulse shows this many beats, and `Show earlier rounds` this many more each time. */
export const PULSE_PAGE = 60
/** The list shows this many rounds, and its button this many more each time. */
export const LIST_PAGE = 20

/** How a beat looks: its mark once ended; under way, `working`, or `newTack` when it starts over. */
export type Look =
  | "start"
  | "better"
  | "same"
  | "worse"
  | "nothing"
  | "did"
  | "waits"
  | "failed"
  | "done"
  | "working"
  | "newTack"

/** One beat as the pulse and the list show it. */
export interface Column {
  /** Unique among the loop's beats: `r7`, or `n3-8` for folded rounds. */
  readonly key: string
  /** The rounds it covers: one for a round, `from` to `to` for folded ones. */
  readonly from: number
  readonly to: number
  readonly look: Look
  /** The number its measure read; `null`: none, or not measured (a gap in the curve). */
  readonly value: number | null
  /** The round itself; `null` for folded rounds. */
  readonly round: Round | null
  readonly startedAt: number
  readonly endedAt: number | null
  readonly usd: number
}

/** How `beat` looks. */
export const lookOf = (beat: Beat): Look => {
  if (beat._tag === "Nothing") return "nothing"
  if (beat.endedAt === null) return beat.newTack ? "newTack" : "working"
  return beat.mark ?? "same"
}

/** `beat` as a column. */
export const columnOf = (beat: Beat): Column =>
  beat._tag === "Nothing"
    ? {
        key: `n${beat.from}-${beat.to}`,
        from: beat.from,
        to: beat.to,
        look: "nothing",
        value: null,
        round: null,
        startedAt: beat.startedAt,
        endedAt: beat.endedAt,
        usd: beat.usd,
      }
    : {
        key: `r${beat.n}`,
        from: beat.n,
        to: beat.n,
        look: lookOf(beat),
        value: beat.measure?.value ?? null,
        round: beat,
        startedAt: beat.startedAt,
        endedAt: beat.endedAt,
        usd: beat.usd,
      }

/** The columns the pulse shows: the last `shown` beats (pages of 60), and how many come before. */
export const columnsOf = (
  loop: LoopView,
  shown: number = PULSE_PAGE,
): { readonly columns: ReadonlyArray<Column>; readonly earlier: number } => {
  const count = Math.max(0, Math.min(loop.beats.length, shown))
  const earlier = loop.beats.length - count
  return { columns: loop.beats.slice(earlier).map(columnOf), earlier }
}

/** The rounds the list shows, the latest first: `shown` of them, and how many are left out. */
export const listOf = (
  loop: LoopView,
  shown: number = LIST_PAGE,
): { readonly rows: ReadonlyArray<Column>; readonly earlier: number } => {
  const count = Math.max(0, Math.min(loop.beats.length, shown))
  const rows = loop.beats
    .slice(loop.beats.length - count)
    .map(columnOf)
    .reverse()
  return { rows, earlier: loop.beats.length - count }
}

/** The curve over the columns: `null` without `until` or before any number. */
export interface Curve {
  /** Per column, in order: its number, `null` for a gap. */
  readonly values: ReadonlyArray<number | null>
  /** The span the axis covers, the goal and every value inside it. */
  readonly low: number
  readonly high: number
  readonly goal: number
}

/** The curve of `columns` toward `until`'s goal; none without `until` or a number to draw. */
export const curveOf = (columns: ReadonlyArray<Column>, until: Until | null): Curve | null => {
  if (until === null) return null
  const values = columns.map((column) => column.value)
  const known = values.filter((value): value is number => value !== null)
  if (known.length === 0) return null
  return {
    values,
    low: Math.min(until.goal, ...known),
    high: Math.max(until.goal, ...known),
    goal: until.goal,
  }
}

/** What `until` counts, in words: `failed` for `# failed`, `coverage %` for `coverage #%`. */
export const whatOf = (until: Until): string =>
  until.words.replace("#", " ").replace(/\s+/g, " ").trim()

/** A value as `until`'s words say it: `3 failed` for `# failed`. */
export const valueText = (until: Until | null, value: number): string =>
  until === null ? String(value) : until.words.replace("#", String(value)).trim()

/** The best value the loop measured, and the first round that measured it; `null`: none. */
export const bestOf = (
  loop: LoopView,
  until: Until | null,
): { readonly value: number; readonly n: number } | null => {
  if (until === null) return null
  let best: { value: number; n: number } | null = null
  for (const beat of loop.beats) {
    const value = beat._tag === "Round" ? (beat.measure?.value ?? null) : null
    if (beat._tag !== "Round" || value === null) continue
    if (best === null || isBetter(until, value, best.value)) best = { value, n: beat.n }
  }
  return best
}

/** The rounds of Claude, in order (round 0 is Daive's own measure). */
const claudeRounds = (loop: LoopView): ReadonlyArray<Round> =>
  loop.beats.filter((beat): beat is Round => beat._tag === "Round" && beat.n > 0)

/** What the loop does now, for the live line under the pulse; `null`: nothing to say. */
export type Live =
  | { readonly _tag: "Starting" }
  | {
      readonly _tag: "Working"
      readonly n: number
      readonly since: number
      readonly newTack: boolean
    }
  | {
      readonly _tag: "Resting"
      readonly why: "every" | "watch" | "retry" | "hands" | "claude" | "beside"
      readonly until: number
    }

/** The live line of a loop whose run has not ended: starting, a round under way, or a rest. */
export const liveOf = (loop: LoopView): Live | null => {
  if (loop.ask !== null) return null
  if (loop.resting !== null) {
    return { _tag: "Resting", why: loop.resting.why, until: loop.resting.until }
  }
  const last = loop.beats.at(-1)
  if (last === undefined) return { _tag: "Starting" }
  if (last._tag === "Round" && last.endedAt === null) {
    return last.n === 0
      ? { _tag: "Starting" }
      : { _tag: "Working", n: last.n, since: last.startedAt, newTack: last.newTack }
  }
  return null
}

/** How a loop's run ended, as its page says it; `null` while it runs or when nothing is to say. */
export type Ending =
  | { readonly _tag: "AlreadyGood" }
  | {
      readonly _tag: "Done"
      readonly from: number | null
      readonly to: number | null
      readonly rounds: number
      readonly ms: number
      readonly usd: number
    }
  | { readonly _tag: "Watched"; readonly ms: number; readonly did: number; readonly rounds: number }
  | { readonly _tag: "Stopped"; readonly value: number | null }
  | { readonly _tag: "Cut"; readonly n: number }

/** The last number a round measured; `null`: none. */
const lastValueOf = (loop: LoopView): number | null => {
  for (const beat of [...loop.beats].reverse()) {
    if (beat._tag === "Round" && beat.measure?.value != null) return beat.measure.value
  }
  return null
}

/** What the page says once the run is `status`. */
export const endingOf = (
  plan: LoopPlan | null,
  loop: LoopView,
  status: string,
  now: number,
): Ending | null => {
  const last = loop.beats.at(-1)
  if (status === "interrupted" && last?._tag === "Round" && last.endedAt === null && last.n > 0) {
    return { _tag: "Cut", n: last.n }
  }
  if (status === "cancelled") return { _tag: "Stopped", value: lastValueOf(loop) }
  if (status !== "succeeded") return null
  const rounds = claudeRounds(loop)
  const lastRound = last?._tag === "Round" ? last : null
  if (rounds.length === 0 && loop.beats.length <= 1 && lastRound?.mark === "done") {
    return { _tag: "AlreadyGood" }
  }
  const lastN = last === undefined ? 0 : last._tag === "Round" ? last.n : last.to
  if (plan !== null && isWatch(plan)) {
    const did = rounds.filter((round) => round.mark === "did").length
    return { _tag: "Watched", ms: activeMs(loop, now), did, rounds: lastN }
  }
  const first = loop.beats[0]
  const from = first?._tag === "Round" ? (first.measure?.value ?? null) : null
  return {
    _tag: "Done",
    from,
    to: lastValueOf(loop),
    rounds: lastN,
    ms: activeMs(loop, now),
    usd: spentUsd(loop),
  }
}

/**
 * Round 0 found no number in its own copy: its setup may have failed (the `[daive] setup` lines of
 * the log say). Only for a loop that reads a number.
 */
export const emptyCopyOf = (plan: LoopPlan | null, loop: LoopView, isolated: boolean): boolean => {
  if (!isolated || plan?.until == null) return false
  const first = loop.beats[0]
  return (
    first?._tag === "Round" &&
    first.n === 0 &&
    first.measure !== null &&
    first.measure.value === null
  )
}

/** The column `index` moves to from `from` by a key of the pulse; `null`: the key is not one. */
export const movedColumn = (key: string, from: number, count: number): number | null => {
  if (count === 0) return null
  switch (key) {
    case "ArrowLeft":
      return Math.max(0, from - 1)
    case "ArrowRight":
      return Math.min(count - 1, from + 1)
    case "Home":
      return 0
    case "End":
      return count - 1
    default:
      return null
  }
}
