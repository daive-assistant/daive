/**
 * The pace of answers at the keyboard: after an answer is sent, the keys that answer (`⌘↵` of a
 * card, the desk's keys) do nothing for 300 ms, so that a key pressed twice never answers two
 * things, the next one included (the desk opens it under my fingers). A key held down never
 * counts either: its repeats are dropped where the key is read. The mouse is not held back.
 */

/** How long the keys that answer rest after an answer is sent. */
export const ANSWER_PAUSE_MS = 300

/** Whether an answer sent at `sentAt` still holds the keys back at `now`. Pure. */
export const isSettling = (sentAt: number | null, now: number): boolean =>
  sentAt !== null && now >= sentAt && now - sentAt < ANSWER_PAUSE_MS

/** When the last answer of this page was sent (`performance.now()`), `null` before the first. */
let lastSentAt: number | null = null

/** An answer leaves now: the keys that answer rest for a moment. */
export const markAnswerSent = (): void => {
  lastSentAt = performance.now()
}

/** Whether the keys that answer rest now, an answer just sent. */
export const answerSettling = (): boolean => isSettling(lastSentAt, performance.now())

/** Whether an answer of this page left in the last `ms`: what changes then is likely its doing. */
export const answerSentWithin = (ms: number): boolean =>
  lastSentAt !== null && performance.now() - lastSentAt < ms
