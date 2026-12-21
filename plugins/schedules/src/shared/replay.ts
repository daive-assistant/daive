/**
 * Last week in Daive, pure: a schedule replayed on when Daive really ran. It has no rules of its
 * own: inside a span of presence the clock looked at least every 30 s, so every due time there is
 * on time; at the start of each span, one `look` of the core's clock (`contracts/clock/look.ts`)
 * says what rang, how late and why, and what was missed.
 */
import {
  type Alarm,
  type LatePolicy,
  look,
  nextOf,
  type Span,
  type When,
} from "@daive/sdk/contracts"

export type { Span }

/** What a due time of the replayed week gave. */
export type Outcome =
  | { readonly _tag: "OnTime"; readonly dueAt: number }
  | {
      readonly _tag: "Late"
      readonly dueAt: number
      readonly ranAt: number
      readonly why: "off" | "asleep"
      /** Earlier due times this run stood for. */
      readonly standsFor: number
    }
  | { readonly _tag: "Missed"; readonly dueAt: number; readonly why: "off" | "asleep" }
  /** Before anything was measured. */
  | { readonly _tag: "Unknown"; readonly dueAt: number }

/** At most this many due times are replayed: a schedule every minute over two weeks is 20,160. */
export const REPLAY_AT_MOST = 25_000

const DAY = 24 * 60 * 60 * 1000

/** The alarm the replay looks at. */
const ALARM = "replay"

/** The due times of `when` in ]from, to], the earliest first, `limit` at most. */
const duesIn = (
  when: When,
  from: number,
  to: number,
  zone: string,
  limit: number,
): ReadonlyArray<number> => {
  const times: Array<number> = []
  let at = from
  while (times.length < limit) {
    const next = nextOf(when, at, zone)
    if (next === null || next > to) break
    times.push(next)
    at = next
  }
  return times
}

/** When Daive was first measured: the start of the earliest span; `null` when none is known. */
export const measuredFromOf = (presence: ReadonlyArray<Span>): number | null =>
  presence.reduce<number | null>(
    (earliest, span) => (earliest === null || span.from < earliest ? span.from : earliest),
    null,
  )

/**
 * `when`, with `late`, replayed on `presence` over ]from, to]: one outcome per due time, the
 * earliest first. Before the first span known, `Unknown`. Inside a span, `OnTime`. In a gap, the
 * `look` at the start of the next span decides the latest due time of the gap (on time within its
 * grace, `Late` if its `LatePolicy` runs it, else `Missed`); the earlier ones of the gap are
 * `Missed`, and the late run stands for them. Due times after the last span are not known yet and
 * are left out.
 */
export const replay = (
  when: When,
  late: LatePolicy,
  presence: ReadonlyArray<Span>,
  from: number,
  to: number,
  zone: string,
): ReadonlyArray<Outcome> => {
  const outcomes: Array<Outcome> = []
  const room = () => REPLAY_AT_MOST - outcomes.length
  const spans = [...presence].sort((a, b) => a.from - b.from)
  const measuredFrom = measuredFromOf(spans)
  let last = from
  if (measuredFrom === null || measuredFrom > from) {
    const until = Math.min(measuredFrom ?? to, to)
    for (const dueAt of duesIn(when, from, until, zone, room())) {
      outcomes.push({ _tag: "Unknown", dueAt })
    }
    last = Math.max(last, until)
  }
  for (const span of spans) {
    if (last >= to || room() <= 0) break
    if (span.to <= last) continue
    if (span.from > last) {
      // A gap: what one look at the start of the span says of it.
      const alarm: Alarm = { id: ALARM, when, late, since: last }
      const looked = look([alarm], new Map(), {
        now: span.from,
        zone,
        startedAt: span.after === "asleep" ? Number.MIN_SAFE_INTEGER : span.from,
        before: null,
      })
      const ring = looked.rings[0]
      if (ring !== undefined) {
        const gapWhy = span.after ?? "off"
        for (const dueAt of duesIn(when, last, Math.min(ring.dueAt - 1, to), zone, room())) {
          outcomes.push({ _tag: "Missed", dueAt, why: gapWhy })
        }
        if (ring.dueAt <= to && room() > 0) {
          const why = ring.why === "onTime" ? gapWhy : ring.why
          outcomes.push(
            ring.why === "onTime"
              ? { _tag: "OnTime", dueAt: ring.dueAt }
              : ring.run
                ? {
                    _tag: "Late",
                    dueAt: ring.dueAt,
                    ranAt: span.from,
                    why,
                    standsFor: ring.missed,
                  }
                : { _tag: "Missed", dueAt: ring.dueAt, why },
          )
        }
      }
      last = span.from
    }
    const end = Math.min(span.to, to)
    for (const dueAt of duesIn(when, last, end, zone, room())) {
      outcomes.push({ _tag: "OnTime", dueAt })
    }
    last = Math.max(last, span.to)
  }
  return outcomes
}

/** How a replayed week went, counted. */
export interface ReplaySummary {
  /** The due times measured (`Unknown` left out). */
  readonly of: number
  /** Those that ran: on time or late. */
  readonly ran: number
  readonly onTime: number
  readonly late: number
  readonly missed: number
  /** The wall time all the on-time runs share (`HH:MM`); `null` when they differ, or none ran on time. */
  readonly onTimeAt: string | null
}

/** The outcomes of `replay`, counted. */
export const summaryOf = (outcomes: ReadonlyArray<Outcome>, zone: string): ReplaySummary => {
  let onTime = 0
  let late = 0
  let missed = 0
  const times = new Set<string>()
  for (const outcome of outcomes) {
    if (outcome._tag === "OnTime") {
      onTime++
      times.add(wallOf(outcome.dueAt, zone)?.time ?? "")
    } else if (outcome._tag === "Late") late++
    else if (outcome._tag === "Missed") missed++
  }
  const only = times.size === 1 ? [...times][0] : undefined
  return {
    of: onTime + late + missed,
    ran: onTime + late,
    onTime,
    late,
    missed,
    onTimeAt: only === undefined || only === "" ? null : only,
  }
}

/** The wall time (`HH:MM`) of `at` in `zone`, and whether its day is a weekend; `null`: no such zone. */
export const wallOf = (
  at: number,
  zone: string,
): { readonly time: string; readonly weekend: boolean } | null => {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    }).formatToParts(at)
    const part = (type: string) => parts.find((one) => one.type === type)?.value ?? ""
    const weekday = part("weekday")
    return {
      time: `${part("hour")}:${part("minute")}`,
      weekend: weekday === "Sat" || weekday === "Sun",
    }
  } catch {
    return null
  }
}

/** Whether Daive was running at `at`. */
export const runningAt = (at: number, presence: ReadonlyArray<Span>): boolean =>
  presence.some((span) => span.from <= at && at <= span.to)

/**
 * Of the last 14 days before `now` of the same sort as `at` (weekdays, or the weekend), on how many
 * Daive was running at the wall time of `at`: « Daive was not running at 07:00 on 8 of the last 10
 * weekdays ». Only the days measured count; `null` when none was, or the zone does not read.
 */
export const usualAt = (
  at: number,
  presence: ReadonlyArray<Span>,
  now: number,
  zone: string,
): { readonly on: number; readonly of: number } | null => {
  const wall = wallOf(at, zone)
  const measuredFrom = measuredFromOf(presence)
  if (wall === null || measuredFrom === null) return null
  const same: When = {
    _tag: "Days",
    days: wall.weekend ? ["sat", "sun"] : ["mon", "tue", "wed", "thu", "fri"],
    at: [wall.time],
  }
  const times = duesIn(same, now - 14 * DAY, now, zone, 14).filter((one) => one >= measuredFrom)
  if (times.length === 0) return null
  const on = times.filter((one) => runningAt(one, presence)).length
  return { on, of: times.length }
}
