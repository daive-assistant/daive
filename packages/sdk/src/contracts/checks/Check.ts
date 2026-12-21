import { Schema } from "effect"
import { type Issue, issueOf } from "../values/Issue.ts"
import { Text } from "../values/Text.ts"
import { ChecksMessages } from "./messages.ts"

/**
 * The checks of an action: commands Daive runs in the run's folder once its body ended well (an
 * agent's once Claude says it is done), whose exit codes judge the work beside what Claude
 * declares. Data of the action's file, copied into each run when it is made (`Run.checks`).
 */

/** How many commands an action may declare. */
export const CHECKS_AT_MOST = 5

/** How long a command may run, in seconds: `default` without a `timeout`. */
export const CHECK_SECONDS = { min: 1, default: 600, max: 1800 } as const

/** The longest command, in characters. */
export const CHECK_RUN_AT_MOST = 2000

/** A check's name: a lower case letter, then lower case letters, digits or dashes, 24 at most. */
export const CHECK_NAME = /^[a-z][a-z0-9-]{0,23}$/

/** Loose on purpose, as an agent file is: `checksIssues` says what is wrong, by field. */
export const CheckSpec = Schema.Struct({
  /** `^[a-z][a-z0-9-]{0,23}$`, unique among the action's checks. */
  name: Schema.String,
  /** One command line, run by my own shell in the run's folder. 1 to 2 000 characters. */
  run: Schema.String,
  /** Seconds before it is stopped; 600 without one. */
  timeout: Schema.optionalKey(Schema.Number),
})
export type CheckSpec = typeof CheckSpec.Type

export const Checks = Schema.Struct({
  commands: Schema.Array(CheckSpec),
  /** Give the work back once when one fails, if the kind can. `true` without one. */
  repair: Schema.optionalKey(Schema.Boolean),
})
export type Checks = typeof Checks.Type

/** The seconds a check may run: its `timeout`, or `CHECK_SECONDS.default`. */
export const checkSecondsOf = (spec: CheckSpec): number => spec.timeout ?? CHECK_SECONDS.default

/**
 * What is wrong with `checks`: 1 to `CHECKS_AT_MOST` of them, each named once by `CHECK_NAME`,
 * with a command of 1 to `CHECK_RUN_AT_MOST` characters and a timeout within `CHECK_SECONDS`.
 * Each `Issue` at its field (`checks.commands.1.name`), its code under `core.checks`. Pure.
 */
export const checksIssues = (checks: Checks): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  const add = (text: Text, at: string) => issues.push(issueOf(text, at))
  if (checks.commands.length === 0) add(ChecksMessages.text("issue.none"), "checks.commands")
  if (checks.commands.length > CHECKS_AT_MOST) {
    add(ChecksMessages.text("issue.tooMany"), "checks.commands")
  }
  checks.commands.forEach((spec, i) => {
    const at = `checks.commands.${i}`
    if (!CHECK_NAME.test(spec.name)) add(ChecksMessages.text("issue.nameInvalid"), `${at}.name`)
    else if (checks.commands.findIndex((other) => other.name === spec.name) !== i) {
      add(ChecksMessages.text("issue.nameDuplicate", { name: spec.name }), `${at}.name`)
    }
    if (spec.run.trim() === "") add(ChecksMessages.text("issue.runEmpty"), `${at}.run`)
    else if (spec.run.length > CHECK_RUN_AT_MOST) {
      add(ChecksMessages.text("issue.runTooLong", { n: CHECK_RUN_AT_MOST }), `${at}.run`)
    }
    const timeout = spec.timeout
    if (
      timeout !== undefined &&
      (!Number.isInteger(timeout) || timeout < CHECK_SECONDS.min || timeout > CHECK_SECONDS.max)
    ) {
      add(ChecksMessages.text("issue.timeoutInvalid"), `${at}.timeout`)
    }
  })
  return issues
}

/**
 * How a check's command ended: its exit code, stopped past its timeout, or never started (the
 * shell could not be, `reason` as the system said it).
 */
export const CheckEnd = Schema.TaggedUnion({
  Exited: { code: Schema.Int },
  TimedOut: { seconds: Schema.Number },
  NotStarted: { reason: Schema.String },
})
export type CheckEnd = typeof CheckEnd.Type

/**
 * What "Try it" shows of a command run before any launch (`TryCommand`): what it printed so far
 * (cleaned, cut and scrubbed), how long it has run, and `end` once it ended (`null` while it runs).
 */
export const TryOutput = Schema.Struct({
  stdout: Schema.String,
  stderr: Schema.String,
  end: Schema.NullOr(CheckEnd),
  durationMs: Schema.Number,
})
export type TryOutput = typeof TryOutput.Type

/** Whether `end` is a pass: exit 0. */
export const passedEnd = (end: CheckEnd): boolean => end._tag === "Exited" && end.code === 0

/**
 * Whether the command of `end` ran and failed of itself: neither "cannot execute" (126) nor
 * "command not found" (127), nor a shell that did not start. A command that could not run is not
 * the work's fault.
 */
export const ranAndFailed = (end: CheckEnd): boolean =>
  end._tag === "TimedOut" ||
  (end._tag === "Exited" && end.code !== 0 && end.code !== 126 && end.code !== 127)

/**
 * Where the checks of a run stand.
 * - `checking`: a round runs (or waits for my yes);
 * - `repairing`: Claude was given the work back once;
 * - `passed`, `repaired` (passed on the round right after the repair), `flaky`, `unsettled`:
 *   the commands said yes, the run ends as its body said;
 * - `failed`: a command said no, the run failed;
 * - `skipped`: not run, `why` says why.
 */
export const CheckedState = Schema.Literals([
  "checking",
  "repairing",
  "passed",
  "repaired",
  "flaky",
  "unsettled",
  "failed",
  "skipped",
])
export type CheckedState = typeof CheckedState.Type

/** What a run and its line keep. Never a command nor its output. `null`: its body has not ended well. */
export const Checked = Schema.Struct({
  state: CheckedState,
  /** Why they were not run: `skipped` only. */
  why: Schema.NullOr(Text),
  /** The command under way (`checking` only): its name, since when (epoch ms). */
  current: Schema.NullOr(Schema.Struct({ name: Schema.String, since: Schema.Number })),
  /** The one repair was asked: never a second, whatever happens after. */
  repairAsked: Schema.Boolean,
})
export type Checked = typeof Checked.Type
