import type { CheckEnd } from "@daive/sdk/contracts"

/**
 * The stamps of a run's checks (`GitSnapshots`): where they are kept, and which failure earns a
 * command its second try on the same files. Pure.
 */

/** The key of the store of the stamps of the run `run`'s checks. */
export const checkStampKey = (run: string): string => `check-${run}`

/**
 * Whether a command that ended with `end` is tried a second time, at once, when the files did not
 * move: it ran and failed. Not after its timeout (as long again), nor when it could not run (126,
 * 127, never started): a second try would say the same.
 */
export const secondTryWorth = (end: CheckEnd): boolean =>
  end._tag === "Exited" && end.code !== 0 && end.code !== 126 && end.code !== 127
