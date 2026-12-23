import { defineMessages } from "../../i18n/index.ts"
import type { Text } from "../values/Text.ts"
import type { RunStatus } from "./Run.ts"
import type { RunResult } from "./RunResult.ts"

/**
 * What the runs context says, namespace `core.run`: the words of a run's statuses (and of an
 * abandon under way) and of Claude's verdicts (one set for every page, the plugins' included,
 * through `runStatusText` and `verdictText`), run errors, refusals of Stop, Pause, Abandon, Resume
 * and Dismiss, and the titles of the core's run notices (references and states only).
 */
export const RunMessages = defineMessages("core.run", {
  en: {
    "status.queued": "Queued",
    "status.preparing": "Preparing",
    "status.running": "Running",
    "status.waiting": "Waiting for me",
    "status.succeeded": "Done",
    "status.failed": "Failed",
    "status.cancelled": "Stopped",
    "status.interrupted": "Interrupted",
    "verdict.ok": "OK",
    "verdict.blocked": "Blocked",
    "verdict.failed": "Failed",
    verdictHint: "Declared by Claude, not checked",
    interruptedByRestart: "A restart of Daive cut this run short.",
    outputMissing: (p: { name: string }) => `The run did not give its output ${p.name}.`,
    unknown: (p: { id: string }) => `Run ${p.id} not found.`,
    ended: "This run has already ended.",
    notResumable: "This run cannot resume: run it again instead.",
    sessionWentOn: "The session of this run went on in a later run: resume that one instead.",
    notDismissable: "Only a failed or interrupted run leaves Waiting for me.",
    kindGone: "The plugin of this action is no longer in this project.",
    stopped: "Stopped as I asked.",
    unexpected: (p: { reason: string }) => `The run stopped on an error: ${p.reason}`,
    noticeWaiting: (p: { action: string; targets: string }) =>
      `${p.action} · ${p.targets} waits for me`,
    noticeSucceeded: (p: { action: string; targets: string }) => `${p.action} · ${p.targets} done`,
    noticeOutput: (p: { action: string; targets: string }) =>
      `${p.action} · ${p.targets}: output ready`,
    noticeFailed: (p: { action: string; targets: string }) => `${p.action} · ${p.targets} failed`,
    noticeInterrupted: (p: { action: string; targets: string }) =>
      `${p.action} · ${p.targets} interrupted`,
    /** The reason of a `Child` wait: the child run, by its action's label. */
    childWaits: (p: { action: string }) => `“${p.action}” waits for me`,
    noSuchWait: "This request no longer waits for an answer.",
    /** `AnswerWait` with an answer of another kind than its wait (a yes to a question). */
    wrongAnswer: "This answer does not fit what the run asks.",
    /** `AnswerWait` to a question someone answered first (another tab). */
    answeredAlready: "This was answered already.",
    /** An answer whose values do not fit the question's fields. */
    "ask.invalid": "This answer does not fit the question.",
    "ask.unknownChoice": "This is not one of the answers the question offers.",
    "ask.unknownField": "The question has no such field.",
    /** The reason of a run I paused (`Run.error` while `paused`). */
    paused: "Paused by me",
    notPausable: "Only a running or waiting run can be paused.",
    /** Why a run I abandoned ended, when its path did not fail. */
    abandoned: "Abandoned as I asked.",
    notAbandonable: "Only a running, waiting, failed or interrupted run can be abandoned.",
    abandonCutByRestart: "A restart of Daive cut its abandon short: it is stopped.",
    /** The word of a run while its abandon path runs (`Run.abandoning`). */
    abandoning: "Abandoning",
    /** A run that waits on the world (an event, a delay), not on me: never "Waiting for me". */
    waitingWorld: "Waiting",
    /** A line of a run's step journal of a version this Daive does not know. */
    "steps.unknownVersion": (p: { version: string }) =>
      `The steps of this run were written by a newer Daive (version ${p.version}).`,
    /** A line of a run's step journal that is not a step. */
    "steps.unreadable": "The steps of this run cannot be read.",
    "steps.unknownStep": (p: { key: string }) => `This run has no step ${p.key}.`,
    /** `StepTooLarge`, for one line of values. */
    "steps.tooLarge": (p: { key: string; max: string }) =>
      `The values of the step ${p.key} are over ${p.max}.`,
    /** `StepTooLarge`, for the values of the whole run. */
    "steps.runTooLarge": (p: { max: string }) =>
      `The values of this run's steps are over ${p.max}.`,
    /** `RunScope.steps.of` or `valuesOf` on a run I am not behind. */
    "steps.notMine": "Only the steps of a run I launched can be read.",
    /** A launch refused by its tree's `Grant.depth`. */
    "limit.depth": (p: { n: number }) => `Too many launches in a row: ${p.n}, the limit.`,
    /** A launch refused by an ancestor's `Grant.starts`. */
    "limit.starts": (p: { n: number }) => `This run already started ${p.n} others, the limit.`,
  },
})

/** The words of a run's status, the same on every page and in every plugin. */
export const runStatusText = (status: RunStatus): Text => RunMessages.text(`status.${status}`)

/**
 * The word of a run where it is shown: "Abandoning" while it abandons, "Waiting" when it waits on
 * the world rather than on me, else its status's word.
 */
export const runStatusWord = (run: {
  readonly status: RunStatus
  readonly abandoning?: boolean
  readonly waitingForMe?: boolean
}): Text =>
  run.abandoning === true
    ? RunMessages.text("abandoning")
    : run.status === "waiting" && run.waitingForMe === false
      ? RunMessages.text("waitingWorld")
      : runStatusText(run.status)

/** The words of Claude's verdict (OK, Blocked, Failed), the same on every page and in every plugin. */
export const verdictText = (verdict: RunResult["verdict"]): Text =>
  RunMessages.text(`verdict.${verdict}`)
