import { Schema } from "effect"
import { Text } from "../values/Text.ts"
import { CheckEnd, type CheckedState, passedEnd } from "./Check.ts"

/**
 * What the checks of a run printed and how each ended, round by round: the file
 * `runs/<id>.checks.json`, beside the run's own, which keeps only where they stand
 * (`Run.checked`).
 */

/** How much of each stream of a command is kept (cleaned, cut in the middle, scrubbed). */
export const CHECK_OUTPUT_AT_MOST = 30_000

/** How many rounds a run keeps, the last ones. */
export const CHECK_ROUNDS_KEPT = 10

/** How many files a round or a repair names, `more` beyond. */
export const CHECK_FILES_AT_MOST = 20

/** One try of a command: how it ended, how long it took, what it printed. */
const Tried = {
  end: CheckEnd,
  durationMs: Schema.Number,
  stdout: Schema.String,
  stderr: Schema.String,
}

/** One command of a round. */
export const CheckAttempt = Schema.Struct({
  name: Schema.String,
  /** The command, scrubbed. */
  run: Schema.String,
  ...Tried,
  /** Its plain second try on the same files, after a failure. `null`: none. */
  second: Schema.NullOr(Schema.Struct(Tried)),
})
export type CheckAttempt = typeof CheckAttempt.Type

/** What a round says of the work. */
export const RoundState = Schema.Literals(["passed", "flaky", "unsettled", "failed"])
export type RoundState = typeof RoundState.Type

/** Every command of the action, run once in order. */
export const CheckRound = Schema.Struct({
  /** 1 for the first round of the run, then on. */
  n: Schema.Int,
  /** When it started, epoch ms. */
  at: Schema.Number,
  state: RoundState,
  attempts: Schema.Array(CheckAttempt),
  /** The stamps of the folder before and after it; `null`: no git, or not taken. */
  before: Schema.NullOr(Schema.String),
  after: Schema.NullOr(Schema.String),
  /** The files that changed during the round, `CHECK_FILES_AT_MOST` at most. */
  moved: Schema.Array(Schema.String),
  /** The stamp left files out. */
  partial: Schema.Boolean,
})
export type CheckRound = typeof CheckRound.Type

export const RunChecks = Schema.Struct({
  /** The last `CHECK_ROUNDS_KEPT` rounds, the oldest first. */
  rounds: Schema.Array(CheckRound),
  /** The one repair, once asked. */
  repair: Schema.NullOr(
    Schema.Struct({
      at: Schema.Number,
      afterRound: Schema.Int,
      session: Schema.NullOr(Schema.String),
      failed: Schema.Array(Schema.String),
      /** Its turn did not end well. */
      error: Schema.NullOr(Text),
      /** What changed between the failure and the next round. */
      changed: Schema.NullOr(
        Schema.Struct({ files: Schema.Array(Schema.String), more: Schema.Int }),
      ),
    }),
  ),
})
export type RunChecks = typeof RunChecks.Type

/** What a run that ran no check yet has kept. */
export const NO_RUN_CHECKS: RunChecks = { rounds: [], repair: null }

/** Whether `attempt` passed in the end: at once, or on its second try. */
export const attemptPassed = (attempt: CheckAttempt): boolean =>
  passedEnd(attempt.end) || (attempt.second !== null && passedEnd(attempt.second.end))

/**
 * What a round says, from its attempts and its stamps, by precedence: `failed` (a command did not
 * pass, its second try neither), `unsettled` (the folder changed while it ran), `flaky` (a
 * command passed on its second try only), `passed`. Pure.
 */
export const stateOfRound = (
  attempts: ReadonlyArray<CheckAttempt>,
  before: string | null,
  after: string | null,
): RoundState => {
  if (!attempts.every(attemptPassed)) return "failed"
  if (before !== null && after !== null && before !== after) return "unsettled"
  if (attempts.some((attempt) => !passedEnd(attempt.end))) return "flaky"
  return "passed"
}

/** The names of the commands of `round` that did not pass. */
export const failedNamesOf = (round: CheckRound): ReadonlyArray<string> =>
  round.attempts.filter((attempt) => !attemptPassed(attempt)).map((attempt) => attempt.name)

/**
 * Where the checks stand once `round` ended: `failed` when it did, `repaired` when it passed right
 * after the repair, else its own state.
 */
export const checkedStateOf = (
  round: Pick<CheckRound, "state">,
  afterRepair: boolean,
): Extract<CheckedState, "passed" | "repaired" | "flaky" | "unsettled" | "failed"> =>
  round.state === "passed" && afterRepair ? "repaired" : round.state

/** `rounds` with `round` last, the oldest beyond `CHECK_ROUNDS_KEPT` gone. */
export const withRound = (checks: RunChecks, round: CheckRound): RunChecks => ({
  ...checks,
  rounds: [...checks.rounds, round].slice(-CHECK_ROUNDS_KEPT),
})

const TEST_PATH = /(?:\.test\.|\.spec\.|_test\.|\/tests\/|\/__tests__\/)/
const TEST_NAME = /(?:^|\/)test_[^/]*$/

/**
 * A test, by its path only (`.test.`, `.spec.`, `_test.`, `test_`, `/tests/`, `/__tests__/`):
 * it names a file, it accuses nobody.
 */
export const isTestFile = (path: string): boolean => {
  const at = `/${path.replaceAll("\\", "/").replace(/^\/+/, "")}`
  return TEST_PATH.test(at) || TEST_NAME.test(at)
}

/**
 * Files named by a round or a repair (`moved`, `RunChecks.repair.changed`), from what the stamps
 * say changed: tests first (they are what a repair should not have touched), then by path,
 * `CHECK_FILES_AT_MOST` at most, `more` counting the others. Pure.
 */
export const filesNamed = (
  paths: Iterable<string>,
): { readonly files: ReadonlyArray<string>; readonly more: number } => {
  const all = [...new Set(paths)].sort((a, b) => {
    const tests = Number(isTestFile(b)) - Number(isTestFile(a))
    return tests !== 0 ? tests : a < b ? -1 : a > b ? 1 : 0
  })
  return {
    files: all.slice(0, CHECK_FILES_AT_MOST),
    more: Math.max(0, all.length - CHECK_FILES_AT_MOST),
  }
}

/**
 * Whether the folder is still what the last round of a run's checks saw (`ReadCheckFreshness`):
 * the same files, files changed since (`CHECK_FILES_AT_MOST` named, `more` beyond), or Daive
 * cannot tell, with why (no git, too many files to tell, the folder gone).
 */
export const CheckFreshness = Schema.TaggedUnion({
  Same: {},
  Changed: { files: Schema.Array(Schema.String), more: Schema.Int },
  Unknown: { reason: Text },
})
export type CheckFreshness = typeof CheckFreshness.Type

/**
 * What `WatchRunChecks` sends: what is kept (first, then at each change), and what the command
 * under way printed so far, four times a second at most.
 */
export const RunChecksEvent = Schema.TaggedUnion({
  Kept: { checks: Schema.NullOr(RunChecks) },
  Live: { name: Schema.String, stdout: Schema.String, stderr: Schema.String },
})
export type RunChecksEvent = typeof RunChecksEvent.Type
