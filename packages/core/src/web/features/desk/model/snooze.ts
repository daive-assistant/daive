/** What a line can be snoozed for: the keys `1` `2` `3` of the menu `s` opens. */
export type SnoozeChoiceId = "hour" | "evening" | "tomorrow"

export interface SnoozeChoice {
  readonly key: "1" | "2" | "3"
  readonly id: SnoozeChoiceId
  /** The moment the line comes back, epoch ms. */
  readonly until: number
}

const HOUR = 3_600_000
/** After this hour of the day, "this evening" is no longer offered. */
const EVENING_CUTOFF = 17
const EVENING = 18
const MORNING = 9

/** `hour` o'clock today (or the day after `days` more) in the zone of the machine. */
const atHour = (now: number, hour: number, days: number): number => {
  const day = new Date(now)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days, hour).getTime()
}

/**
 * The ways to snooze a line at `now`: for an hour, until 6:00 PM (before 5:00 PM only), until
 * tomorrow at 9:00 AM; the keys stay the same when the second is not offered (`1` `3`). Pure.
 */
export const snoozeChoices = (now: number): ReadonlyArray<SnoozeChoice> => {
  const hour = new Date(now).getHours()
  return [
    { key: "1", id: "hour", until: now + HOUR },
    ...(hour < EVENING_CUTOFF
      ? [{ key: "2", id: "evening", until: atHour(now, EVENING, 0) } as const]
      : []),
    { key: "3", id: "tomorrow", until: atHour(now, MORNING, 1) },
  ]
}

/** The choice a key picks among `choices`, `null` for another key. */
export const snoozeChoiceOf = (
  choices: ReadonlyArray<SnoozeChoice>,
  key: string,
): SnoozeChoice | null => choices.find((choice) => choice.key === key) ?? null
