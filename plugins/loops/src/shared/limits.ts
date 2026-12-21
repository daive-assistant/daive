/**
 * The loop's numbers, in one place: constants, not settings. A loop's own bounds (rounds, hours,
 * dollars) are its inputs; these decide when it changes its approach, asks me, or gives up.
 */
export const LOOP_LIMITS = {
  /** Rounds without a better result before a new tack, then before it asks me. */
  newTackAfter: 3,
  askAfter: 5,
  /** A new session past this share of the context window, or after this many rounds when it is unknown. */
  contextShare: 0.6,
  roundsPerSession: 8,
  /** How long after my last message the loop waits before its next round. */
  handsOffMs: 120_000,
  /** The rest of a watch (a loop without a check) that has no `every`, in minutes. */
  watchMinutes: 15,
  /** The rests after a failed round, in minutes: the third failure asks me. */
  retryMinutes: [1, 5, 15],
  /** How long the check may run, in seconds. */
  checkSeconds: 600,
  /** Claude's turns in one round, and how long a round may last. */
  roundTurns: 200,
  roundMs: 5_400_000,
  /** The end of the check's output kept per round, and how many rounds keep it. */
  tailChars: 8_000,
  tailsKept: 10,
  /** The notebook a new session starts with, in characters. */
  notebookChars: 8_000,
  /** My sentences kept for the loop's Claude: how many, and how long each. */
  wordsKept: 5,
  wordsChars: 500,
  /** What `Go on` adds to the bounds. */
  goOn: { rounds: 10, hours: 4, dollars: 5 },
} as const // constants, not settings
