/**
 * The countdown of a toast, as data: it runs for `duration`, pauses while I hover or
 * focus the toast or the tab is hidden, and resumes where it stopped. Pure: the Toaster keeps one
 * per toast and sets one timer for what remains.
 */
export interface Countdown {
  /** What is left when it last paused or started. */
  readonly remaining: number
  /** When it last started running; `null` while paused. */
  readonly since: number | null
}

export const startCountdown = (duration: number, now: number): Countdown => ({
  remaining: Math.max(0, duration),
  since: now,
})

/** What is left at `now`. */
export const remainingAt = (countdown: Countdown, now: number): number =>
  countdown.since === null
    ? countdown.remaining
    : Math.max(0, countdown.remaining - (now - countdown.since))

export const pauseCountdown = (countdown: Countdown, now: number): Countdown =>
  countdown.since === null ? countdown : { remaining: remainingAt(countdown, now), since: null }

export const resumeCountdown = (countdown: Countdown, now: number): Countdown =>
  countdown.since === null ? { remaining: countdown.remaining, since: now } : countdown

/** Whether the countdown waits: the pointer is on the toast, the focus in it, or the tab hidden. */
export const isCountdownPaused = (state: {
  readonly hovered: boolean
  readonly focused: boolean
  readonly hidden: boolean
}): boolean => state.hovered || state.focused || state.hidden
