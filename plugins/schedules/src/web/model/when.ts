import { WEEKDAYS, type Weekday, type When } from "@daive/sdk/contracts"
import { whenOfKind } from "@daive/sdk/web"

/** The kinds of moment as the editor's cards offer them: « every day » apart from « some days ». */
export const WHEN_CARDS = ["once", "every", "daily", "some", "monthly", "cron"] as const
export type WhenCard = (typeof WHEN_CARDS)[number]

const WORKING_DAYS: readonly [Weekday, ...Array<Weekday>] = ["mon", "tue", "wed", "thu", "fri"]
const EVERY_DAY = WEEKDAYS as unknown as readonly [Weekday, ...Array<Weekday>]

/** The card `when` is under. */
export const cardOf = (when: When): WhenCard => {
  switch (when._tag) {
    case "Once":
      return "once"
    case "Every":
      return "every"
    case "Days":
      return when.days.length === WEEKDAYS.length ? "daily" : "some"
    case "Monthly":
      return "monthly"
    case "Cron":
      return "cron"
  }
}

/** The moment of the card `card`, keeping of `previous` what still means something. */
export const whenOfCard = (card: WhenCard, previous: When, now: number): When => {
  switch (card) {
    case "once":
      return whenOfKind("Once", previous, now)
    case "every":
      return whenOfKind("Every", previous, now)
    case "monthly":
      return whenOfKind("Monthly", previous, now)
    case "cron":
      return whenOfKind("Cron", previous, now)
    case "daily":
    case "some": {
      const when = whenOfKind("Days", previous, now)
      if (when._tag !== "Days") return when
      if (card === "daily") return { ...when, days: EVERY_DAY }
      return when.days.length < WEEKDAYS.length ? when : { ...when, days: WORKING_DAYS }
    }
  }
}

/** The unit an interval is said in, and how many. */
export interface Interval {
  readonly unit: "minutes" | "hours"
  readonly amount: number
}

const AMOUNTS: Readonly<Record<Interval["unit"], ReadonlyArray<number>>> = {
  minutes: [5, 10, 15, 20, 30, 45],
  hours: [1, 2, 3, 4, 6, 8, 12],
}

/** An interval in the largest unit that says it whole: 90 minutes stays in minutes. */
export const intervalOf = (minutes: number): Interval =>
  minutes % 60 === 0
    ? { unit: "hours", amount: minutes / 60 }
    : { unit: "minutes", amount: minutes }

export const minutesOf = (interval: Interval): number =>
  interval.unit === "hours" ? interval.amount * 60 : interval.amount

/** The amounts offered in `unit`, the one it holds among them. */
export const amountsOf = (interval: Interval): ReadonlyArray<number> => {
  const offered = AMOUNTS[interval.unit]
  return offered.includes(interval.amount)
    ? offered
    : [...offered, interval.amount].toSorted((a, b) => a - b)
}

/** The interval in `unit`, at the amount a person starts from. */
export const intervalIn = (unit: Interval["unit"]): Interval =>
  unit === "hours" ? { unit, amount: 1 } : { unit, amount: 30 }
