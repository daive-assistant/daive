import {
  duesOf,
  type Firing,
  nextOf,
  perDayOf,
  type RunSummary,
  type Text,
  type When,
} from "@daive/sdk/contracts"
import { type Span, usualAt, wallOf } from "../../shared/replay.ts"

/** A schedule as the agenda reads it: its moment, and from when it rings here. */
export interface AgendaSchedule {
  readonly name: string
  readonly label: string
  readonly when: When
  /**
   * Nothing rings before it (`Here.from`); `null`: nothing rings on this machine (off here,
   * paused until I resume, or it cannot run now).
   */
  readonly from: number | null
}

/** What the agenda is made of: nothing is stored, everything is joined here. */
export interface AgendaInput {
  readonly schedules: ReadonlyArray<AgendaSchedule>
  /** The firings of the schedules' rules (`WatchFirings`), each with its due time (`Firing.due`). */
  readonly firings: ReadonlyArray<Firing>
  /** The runs their rules launched (`WatchRuns` with `RunFilter.rule`). */
  readonly runs: ReadonlyArray<RunSummary>
  readonly now: number
  /** The machine's zone: midnight is its own. */
  readonly zone: string
  /** How many days it shows, today included. */
  readonly days: number
  /**
   * When Daive ran (`ListPresence`): today's hours it was not running become bands, and a time to
   * come it is usually off at is told. Absent or `null`: neither.
   */
  readonly presence?: ReadonlyArray<Span> | null | undefined
}

/** Of the last days of the same sort, on how many Daive was running at a time to come (`usualAt`). */
export interface Usual {
  readonly on: number
  readonly of: number
  /** The wall time, `HH:MM`. */
  readonly time: string
  readonly weekend: boolean
}

/** A line of the agenda. Each one names its schedule (`name`) and when it stands (`at`). */
export type AgendaRow =
  /** A firing of today that launched a run: when it was due, and its run once read. */
  | {
      readonly _tag: "Ran"
      readonly name: string
      readonly label: string
      readonly at: number
      readonly firing: Firing
      readonly run: RunSummary | null
    }
  /** A frequent schedule's runs of today, on one line: how many, how many failed. */
  | {
      readonly _tag: "RanMany"
      readonly name: string
      readonly label: string
      readonly at: number
      readonly count: number
      readonly failed: number
    }
  /** Its firings of today that a guardrail or its last run skipped, counted, never one by one. */
  | {
      readonly _tag: "Skipped"
      readonly name: string
      readonly label: string
      readonly at: number
      readonly count: number
      readonly note: Text | null
    }
  /** Due times of today it did not keep, Daive not running until `until`, counted. */
  | {
      readonly _tag: "Missed"
      readonly name: string
      readonly label: string
      readonly at: number
      readonly count: number
      readonly until: number
    }
  /** A time to come; `usuallyOff`: Daive was not running at that time on most of the last days. */
  | {
      readonly _tag: "Next"
      readonly name: string
      readonly label: string
      readonly at: number
      readonly usuallyOff?: Usual
    }
  /** A frequent schedule's times to come on that day, on one line: the first, then how many. */
  | {
      readonly _tag: "NextMany"
      readonly name: string
      readonly label: string
      readonly at: number
      readonly count: number
    }

/** One day of the agenda, from its midnight to the next. */
export interface AgendaDay {
  readonly start: number
  readonly end: number
  readonly today: boolean
  /** Its lines in time order, `AGENDA_DAY_AT_MOST` at most. */
  readonly rows: ReadonlyArray<AgendaRow>
  /** How many lines it has beyond those: « and 34 more ». */
  readonly more: number
  /** Today's hours, up to now, when Daive was not running: the grey bands. Other days: none. */
  readonly bands: ReadonlyArray<{ readonly from: number; readonly to: number }>
}

/** A gap shorter than this is no band: Daive looks at the clock only every 30 s. */
export const BAND_AT_LEAST = 5 * 60 * 1000

/** The hours of [from, to[ when Daive was not running, by `presence`; none before it was measured. */
export const bandsOf = (
  presence: ReadonlyArray<Span>,
  from: number,
  to: number,
): ReadonlyArray<{ readonly from: number; readonly to: number }> => {
  const spans = [...presence].sort((a, b) => a.from - b.from)
  const first = spans[0]
  if (first === undefined) return []
  const bands: Array<{ readonly from: number; readonly to: number }> = []
  let at = Math.max(from, first.from)
  for (const span of spans) {
    if (span.to <= at) continue
    if (span.from >= to) break
    if (span.from > at) bands.push({ from: at, to: span.from })
    at = Math.max(at, span.to)
  }
  if (at < to && spans.at(-1) !== undefined) bands.push({ from: at, to })
  return bands.filter((band) => band.to - band.from >= BAND_AT_LEAST)
}

/** A day shows this many lines at most, then « and N more ». */
export const AGENDA_DAY_AT_MOST = 20

/** More times than this a day, and a schedule holds on one line per day. */
export const FOLD_ABOVE = 6

/** How many days the agenda shows at first. */
export const AGENDA_DAYS = 7

const HOUR = 3_600_000

/** Every midnight: the same `When` reads the days of the zone, its changes of hour included. */
const MIDNIGHT: When = {
  _tag: "Days",
  days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
  at: ["00:00"],
}

/** The midnight of the day of `at` in `zone`; `at` itself when the zone cannot be read. */
export const midnightOf = (at: number, zone: string): number =>
  duesOf(MIDNIGHT, at - 30 * HOUR, at, zone).latest ?? at

/** The midnight after `at` in `zone`; a day later when the zone cannot be read. */
const nextMidnightOf = (at: number, zone: string): number =>
  nextOf(MIDNIGHT, at, zone) ?? at + 24 * HOUR

/** Whether `when` holds on one line per day. */
export const isFrequent = (when: When, zone: string): boolean => perDayOf(when, zone) > FOLD_ABOVE

/** The days of the agenda: today from its midnight, then each next one. */
const daysOf = (
  now: number,
  zone: string,
  count: number,
): ReadonlyArray<readonly [number, number]> => {
  const days: Array<readonly [number, number]> = []
  let start = midnightOf(now, zone)
  for (let i = 0; i < count; i++) {
    const end = nextMidnightOf(start, zone)
    days.push([start, end])
    start = end
  }
  return days
}

/** The times of `when` in [from, to[, at most `limit`. */
const timesIn = (when: When, from: number, to: number, zone: string, limit: number) => {
  const times: Array<number> = []
  let at = from - 1
  while (times.length < limit) {
    const next = nextOf(when, at, zone)
    if (next === null || next >= to) break
    times.push(next)
    at = next
  }
  return times
}

/** A day's times to come of `schedule`, from `from` on: one line each, or one line in all. */
const nextRows = (
  schedule: AgendaSchedule,
  from: number,
  to: number,
  zone: string,
  usualOf: (at: number) => Usual | null,
): ReadonlyArray<AgendaRow> => {
  if (schedule.from === null) return []
  const start = Math.max(from, schedule.from)
  if (start >= to) return []
  const base = { name: schedule.name, label: schedule.label }
  if (isFrequent(schedule.when, zone)) {
    const first = nextOf(schedule.when, start - 1, zone)
    if (first === null || first >= to) return []
    const count = duesOf(schedule.when, start - 1, to - 1, zone).count
    return [{ _tag: "NextMany", ...base, at: first, count }]
  }
  return timesIn(schedule.when, start, to, zone, FOLD_ABOVE * 4).map((at): AgendaRow => {
    const usual = usualOf(at)
    return usual === null || usual.on * 2 >= usual.of
      ? { _tag: "Next", ...base, at }
      : { _tag: "Next", ...base, at, usuallyOff: usual }
  })
}

/**
 * When a firing of today stands in the agenda: its due time, else when it fired; when it fired,
 * too, for one due before `start` (yesterday's, rung this morning).
 */
const firingAt = (firing: Firing, start: number): number => {
  const due = firing.due?.at
  return due === undefined || due < start ? firing.at : due
}

/** Today's lines of what already happened, for the firings of one rule. */
const pastRows = (
  name: string,
  label: string,
  frequent: boolean,
  firings: ReadonlyArray<Firing>,
  runs: ReadonlyMap<string, RunSummary>,
  start: number,
): ReadonlyArray<AgendaRow> => {
  const at = (firing: Firing) => firingAt(firing, start)
  const rows: Array<AgendaRow> = []
  const base = { name, label }
  const skipped = firings.filter((firing) => firing.status === "skipped")
  const launched = firings.filter((firing) => firing.status !== "skipped")
  if (frequent && launched.length > 0) {
    const failed = launched.filter(
      (firing) => firing.run !== null && runs.get(firing.run)?.status === "failed",
    ).length
    rows.push({
      _tag: "RanMany",
      ...base,
      at: Math.min(...launched.map(at)),
      count: launched.length,
      failed,
    })
  } else {
    for (const firing of launched) {
      const run = firing.run === null ? null : (runs.get(firing.run) ?? null)
      rows.push({ _tag: "Ran", ...base, at: at(firing), firing, run })
    }
  }
  const first = skipped[0]
  if (first !== undefined) {
    rows.push({
      _tag: "Skipped",
      ...base,
      at: Math.min(...skipped.map(at)),
      count: skipped.length,
      note: first.note,
    })
  }
  const missed = firings.filter((firing) => (firing.due?.missed ?? 0) > 0)
  if (missed.length > 0) {
    const count = missed.reduce((sum, firing) => sum + (firing.due?.missed ?? 0), 0)
    const until = Math.max(...missed.map((firing) => firing.at))
    rows.push({ _tag: "Missed", ...base, at: Math.min(...missed.map(at)), count, until })
  }
  return rows
}

/** Lines in time order; the same time by label, then by name. */
const byTime = (a: AgendaRow, b: AgendaRow): number =>
  a.at - b.at || a.label.localeCompare(b.label) || a.name.localeCompare(b.name)

/**
 * The agenda, from this morning to the days ahead (screen 1): today's firings of the schedules'
 * rules joined with their runs (what ran, how late, what failed; a frequent schedule's on one
 * line; what was skipped or missed counted), then the times to come of each schedule that rings
 * here, from its `from` on, a frequent one on one line per day. Each day from its midnight in
 * `zone`, at most `AGENDA_DAY_AT_MOST` lines and how many more. Pure: it stores nothing.
 */
export const agendaOf = (input: AgendaInput): ReadonlyArray<AgendaDay> => {
  const { now, zone } = input
  const days = daysOf(now, zone, input.days)
  const runs: ReadonlyMap<string, RunSummary> = new Map(input.runs.map((run) => [run.id, run]))
  const byName: ReadonlyMap<string, AgendaSchedule> = new Map(
    input.schedules.map((schedule) => [schedule.name, schedule]),
  )
  const presence = input.presence ?? null
  // The same wall time on the same sort of day is read once.
  const usuals = new Map<string, Usual | null>()
  const usualOf = (at: number): Usual | null => {
    if (presence === null) return null
    const wall = wallOf(at, zone)
    if (wall === null) return null
    const key = `${wall.weekend}:${wall.time}`
    const known = usuals.get(key)
    if (known !== undefined) return known
    const usual = usualAt(at, presence, now, zone)
    const value = usual === null ? null : { ...usual, ...wall }
    usuals.set(key, value)
    return value
  }
  return days.map(([start, end], index): AgendaDay => {
    const today = index === 0
    const rows: Array<AgendaRow> = []
    if (today) {
      const ofToday = new Map<string, Array<Firing>>()
      for (const firing of input.firings) {
        if (firing.at < start || firing.at >= end) continue
        const list = ofToday.get(firing.rule) ?? []
        list.push(firing)
        ofToday.set(firing.rule, list)
      }
      for (const [name, firings] of ofToday) {
        const schedule = byName.get(name)
        const label = schedule?.label ?? firings[0]?.ruleName ?? name
        const frequent = schedule !== undefined && isFrequent(schedule.when, zone)
        rows.push(...pastRows(name, label, frequent, firings, runs, start))
      }
    }
    const from = today ? now + 1 : start
    for (const schedule of input.schedules) {
      rows.push(...nextRows(schedule, from, end, zone, usualOf))
    }
    rows.sort(byTime)
    return {
      start,
      end,
      today,
      rows: rows.slice(0, AGENDA_DAY_AT_MOST),
      more: Math.max(0, rows.length - AGENDA_DAY_AT_MOST),
      bands: today && presence !== null ? bandsOf(presence, start, now) : [],
    }
  })
}

/** Whether `row` already happened (above « now ») or is to come. */
export const isPast = (row: AgendaRow): boolean => row._tag !== "Next" && row._tag !== "NextMany"
