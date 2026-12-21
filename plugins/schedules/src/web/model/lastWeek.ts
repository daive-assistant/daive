import type { LatePolicy, When } from "@daive/sdk/contracts"
import {
  measuredFromOf,
  type Outcome,
  type ReplaySummary,
  replay,
  type Span,
  summaryOf,
} from "../../shared/replay.ts"
import { isFrequent, midnightOf } from "./agenda.ts"

/** How many days « Last week in Daive » replays: the seven before today. */
export const LAST_WEEK_DAYS = 7

const DAY = 24 * 60 * 60 * 1000

/** One day of the replayed week. */
export interface LastWeekDay {
  readonly start: number
  readonly end: number
  /** When Daive ran that day, clipped to it. */
  readonly running: ReadonlyArray<{ readonly from: number; readonly to: number }>
  /** Its due times and what they gave (`Unknown` left out). */
  readonly outcomes: ReadonlyArray<Outcome>
}

/** The replayed week, or why it cannot be shown. */
export type LastWeek =
  /** Daive has not run for a day yet. */
  | { readonly _tag: "None" }
  | {
      readonly _tag: "Week"
      /** The days measured, the oldest first: fewer than seven when Daive is new here. */
      readonly days: ReadonlyArray<LastWeekDay>
      /** Fewer than seven days known: how many. */
      readonly short: number | null
      readonly summary: ReplaySummary
      /** A frequent schedule is told in one sentence, not point by point. */
      readonly dense: boolean
      /** Every outcome of the week, the earliest first. */
      readonly outcomes: ReadonlyArray<Outcome>
    }

/**
 * `when` replayed on the seven days before today (`replay`), cut by day in `zone`: what Daive
 * would have done on my last week. Before Daive ran for a day, `None`; the days before it was
 * measured are left out, and `short` says how many are known.
 */
export const lastWeekOf = (input: {
  readonly when: When
  readonly late: LatePolicy
  readonly presence: ReadonlyArray<Span>
  readonly now: number
  readonly zone: string
}): LastWeek => {
  const { when, late, presence, now, zone } = input
  const measuredFrom = measuredFromOf(presence)
  if (measuredFrom === null || now - measuredFrom < DAY) return { _tag: "None" }
  const to = midnightOf(now, zone)
  const starts: Array<number> = []
  let start = to
  for (let i = 0; i < LAST_WEEK_DAYS; i++) {
    start = midnightOf(start - 1, zone)
    starts.unshift(start)
  }
  const from = starts[0] ?? to - LAST_WEEK_DAYS * DAY
  const outcomes = replay(when, late, presence, from - 1, to - 1, zone).filter(
    (one) => one._tag !== "Unknown",
  )
  const days: Array<LastWeekDay> = []
  for (const [index, dayStart] of starts.entries()) {
    const dayEnd = starts[index + 1] ?? to
    if (dayEnd <= measuredFrom) continue
    days.push({
      start: dayStart,
      end: dayEnd,
      running: presence
        .filter((span) => span.to > dayStart && span.from < dayEnd)
        .map((span) => ({ from: Math.max(span.from, dayStart), to: Math.min(span.to, dayEnd) })),
      outcomes: outcomes.filter((one) => one.dueAt >= dayStart && one.dueAt < dayEnd),
    })
  }
  return {
    _tag: "Week",
    days,
    short: days.length < LAST_WEEK_DAYS ? days.length : null,
    summary: summaryOf(outcomes, zone),
    dense: isFrequent(when, zone),
    outcomes,
  }
}

/**
 * The latest due time missed last week and when Daive came back after it: the line under the
 * sentence. `null` when nothing was missed.
 */
export const lastMissOf = (
  week: LastWeek,
  presence: ReadonlyArray<Span>,
): { readonly dueAt: number; readonly why: "off" | "asleep"; readonly until: number } | null => {
  if (week._tag === "None") return null
  const missed = week.outcomes.filter((one) => one._tag === "Missed").at(-1)
  if (missed === undefined || missed._tag !== "Missed") return null
  const back = presence
    .filter((span) => span.from > missed.dueAt)
    .reduce<number | null>((min, span) => (min === null || span.from < min ? span.from : min), null)
  return back === null ? null : { dueAt: missed.dueAt, why: missed.why, until: back }
}
