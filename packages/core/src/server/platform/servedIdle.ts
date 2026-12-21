import { Duration } from "effect"

/** How often a served process is looked at: a beat. */
export const SERVED_BEAT: Duration.Duration = Duration.seconds(30)

/** The beats in a row a served process went without anyone connected. */
export interface IdleCount {
  /** With nobody connected and nothing busy. */
  readonly quiet: number
  /** With nobody connected, busy or not. */
  readonly alone: number
}

export const IDLE_START: IdleCount = { quiet: 0, alone: 0 }

/** What a beat saw: how many are connected, and whether the process is busy. */
export interface IdleSight {
  readonly open: number
  readonly busy: boolean
}

/** How many beats in a row stop it: quiet ones, or alone ones whatever is busy. */
export interface IdleLimits {
  readonly quiet: number
  readonly alone: number
}

/**
 * The count after one beat. A beat counts as one whatever time passed since the one before: a
 * machine that slept hours between two did not leave a process unused for hours, and the page
 * that used it gets the time to connect again once it wakes up.
 */
export const idleBeat = (count: IdleCount, sight: IdleSight): IdleCount =>
  sight.open > 0
    ? IDLE_START
    : { quiet: sight.busy ? 0 : count.quiet + 1, alone: count.alone + 1 }

/** Whether the count stops the process. */
export const idleOver = (count: IdleCount, limits: IdleLimits): boolean =>
  count.quiet >= limits.quiet || count.alone >= limits.alone

/** How many beats of `beat` make `duration`, one at least. */
export const beatsIn = (duration: Duration.Input, beat: Duration.Input = SERVED_BEAT): number =>
  Math.max(1, Math.ceil(Duration.toMillis(duration) / Duration.toMillis(beat)))
