import { perDayOf, type RunSummary, type Text, type When } from "@daive/sdk/contracts"
import { ScheduleMessages } from "../../messages.ts"

/** How many ended runs the usual duration is the median of. */
const LAST_RUNS = 10

/** Fewer ended runs than this: no usual duration yet. */
const RUNS_FOR_DURATION = 3

/** How often a schedule runs, and how long its runs usually take (`null`: not known yet). */
export interface Volume {
  readonly often: Text
  /** The median duration of its last ended runs, in milliseconds. */
  readonly usualMs: number | null
}

/** How often `when` runs, in the largest unit that keeps it whole: a day, a week, a month. */
const oftenOf = (when: When, zone: string): Text => {
  switch (when._tag) {
    case "Monthly":
      return ScheduleMessages.text("volume.perMonth")
    case "Days":
      if (when.days.length < 7) {
        return ScheduleMessages.text("volume.perWeek", {
          n: when.days.length * new Set(when.at).size,
        })
      }
      return ScheduleMessages.text("volume.perDay", { n: perDayOf(when, zone) })
    case "Every":
      if (when.days !== undefined && when.days.length < 7) {
        return ScheduleMessages.text("volume.perWeek", {
          n: when.days.length * perDayOf(when, zone),
        })
      }
      return ScheduleMessages.text("volume.perDay", { n: perDayOf(when, zone) })
    default:
      return ScheduleMessages.text("volume.perDay", { n: perDayOf(when, zone) })
  }
}

/**
 * The volume of a schedule (screen 3): how often `when` runs, and the median duration of the last
 * 10 of `runs` that ended (newest first), once at least 3 did. No amount of money. Pure.
 */
export const volumeOf = (runs: ReadonlyArray<RunSummary>, when: When, zone: string): Volume => {
  const durations = runs
    .flatMap((run) =>
      run.startedAt !== null && run.endedAt !== null ? [run.endedAt - run.startedAt] : [],
    )
    .slice(0, LAST_RUNS)
    .toSorted((a, b) => a - b)
  if (durations.length < RUNS_FOR_DURATION) return { often: oftenOf(when, zone), usualMs: null }
  const middle = Math.floor(durations.length / 2)
  const usualMs =
    durations.length % 2 === 1
      ? (durations[middle] ?? 0)
      : ((durations[middle - 1] ?? 0) + (durations[middle] ?? 0)) / 2
  return { often: oftenOf(when, zone), usualMs }
}
