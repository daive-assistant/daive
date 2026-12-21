/**
 * What Claude reads when it calls one of Claude Code's own wake-ups (`/loop` makes it call
 * `ScheduleWakeup`, or `CronCreate` with an interval): Daive refuses the call, and the core says why
 * (they die with the process), then this plugin says what to call for something that repeats. Pure.
 */
import { LAUNCH_TOOL_NAME } from "@daive/sdk/contracts"

/** Claude Code's own wake-ups, which live in a process Daive closes once it is idle. */
export const WAKE_UPS: ReadonlyArray<string> = ["ScheduleWakeup", "CronCreate"]

/** The action Claude launches for something that repeats: a loop. */
export const LOOP_ACTION = "loop:new"

/**
 * The sentence the plugin adds when the session has `core_launch`, else nothing: without the tool,
 * Claude could not do what it says. What Claude reads, in English, like the core's own.
 */
export const REDIRECT_SAY =
  `For something that repeats, call ${LAUNCH_TOOL_NAME} with action "${LOOP_ACTION}". ` +
  "Inputs: goal (everything it must know: it does not see this conversation), every (minutes), " +
  'check (a shell command that succeeds when it is done), until ("# failed = 0"). ' +
  "Give a check whenever one exists."

/** What `SessionRules.redirect` asks of the plugin: the tools refused, and what Claude reads. */
export const redirectOf = {
  tools: WAKE_UPS,
  say: (given: ReadonlySet<string>): string | null =>
    given.has(LAUNCH_TOOL_NAME) ? REDIRECT_SAY : null,
}
