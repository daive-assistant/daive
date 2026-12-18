/**
 * A `When` and a late time in a sentence, pure: keys of the catalog `core.clock`, read the same by
 * the server and the web.
 */
import type { Text } from "../values/Text.ts"
import { ClockMessages } from "./messages.ts"
import { WEEKDAYS, type Weekday, type When } from "./When.ts"

/** The codes of the days in week order, Monday first: `"mon,wed,fri"`. */
const daysCode = (days: ReadonlyArray<Weekday>): string =>
  WEEKDAYS.filter((day) => days.includes(day)).join(",")

/** "Every weekday at 09:00 and 17:30"; keys of the catalog `core.clock`. */
export const whenText = (when: When): Text => {
  switch (when._tag) {
    case "Once":
      return ClockMessages.text("when.once", { at: when.at })
    case "Every":
      return ClockMessages.text("when.every", {
        minutes: when.minutes,
        from: when.between?.[0] ?? "",
        to: when.between?.[1] ?? "",
        days: when.days === undefined ? "" : daysCode(when.days),
      })
    case "Days":
      return ClockMessages.text("when.days", {
        days: daysCode(when.days),
        at: [...new Set(when.at)].sort().join(","),
      })
    case "Monthly":
      return when.day === "last"
        ? ClockMessages.text("when.monthlyLast", { at: when.at })
        : ClockMessages.text("when.monthly", { day: when.day, at: when.at })
    case "Cron":
      return ClockMessages.text("when.cron", { expression: when.expression.trim() })
  }
}

/** "Your machine was asleep at 09:00. Ran 40 minutes late"; `null` when on time. */
export const lateText = (due: {
  readonly dueAt: number
  readonly lateMinutes: number
  readonly why: string
  readonly run: boolean
}): Text | null => {
  if (due.why !== "off" && due.why !== "asleep") return null
  const params = { why: due.why, at: due.dueAt, minutes: Math.max(0, Math.round(due.lateMinutes)) }
  return due.run
    ? ClockMessages.text("late.ran", params)
    : ClockMessages.text("late.tooLate", params)
}
