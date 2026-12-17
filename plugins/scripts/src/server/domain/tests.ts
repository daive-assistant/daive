import type { RunStatus } from "@daive/sdk/contracts"

/**
 * A test is a frozen copy of what the editor shows, launched as an action of its own that only I
 * launch, by hand: its name starts with `~`, which no script's name does, so that neither its runs
 * nor its state are ever taken for a script's (a run's subject is matched by prefix).
 */
export const TEST_PREFIX = "~test-"

/** The folder of the copies, under the plugin's data folder (never in git). */
export const TESTS_FOLDER = "tests"

/** The name of the test `id`, as its action and its runs are named. */
export const testNameOf = (id: string): string => `${TEST_PREFIX}${id}`

/** The id of the test named `name`; `null`: it names a script, not a test. */
export const testIdOf = (name: string): string | null =>
  name.startsWith(TEST_PREFIX) ? name.slice(TEST_PREFIX.length) : null

/** How long a copy nobody launched yet is kept, for the launch dialog that opens on it. */
export const UNLAUNCHED_KEPT_MS = 60 * 60 * 1000

/**
 * The statuses of a run of a script that may still load a file of its folder: one that ended, or
 * was interrupted (a script's run is never taken up again), needs it no more.
 */
export const LIVE_STATUSES: ReadonlyArray<RunStatus> = ["queued", "preparing", "running", "waiting"]

/**
 * Whether a copy is kept when the copies are cleared (at a new test, and when the server starts):
 * while a run of it may still load one of its files, and for an hour after it was made, for its
 * launch; `madeAt` is `null` for a copy of an earlier start of the server, which nobody can launch
 * any more.
 */
export const keepsCopy = (copy: {
  readonly madeAt: number | null
  readonly live: boolean
  readonly now: number
}): boolean => copy.live || (copy.madeAt !== null && copy.now - copy.madeAt < UNLAUNCHED_KEPT_MS)
